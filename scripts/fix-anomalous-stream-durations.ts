import { Database } from "bun:sqlite";
import { resolve } from "node:path";
import { buildStreamSearchText } from "../src/shared/searchText";

const splits = [
  {
    externalId: "e20dd867-80db-4058-a57e-c7c62c8417bf",
    date: "2024-10-03", title: "一起玩游戏┗|｀O′|┛", duration: 18195,
    keep: ["BV16vxdemETV", "BV1FexdeEECf", "BV1fvxde2EkL"],
    nextDate: "2024-10-04", nextStart: "18:55", nextTitle: "(｡･∀･)ﾉﾞ嗨海海~",
    nextDuration: 18561, nextTags: ["一起看"], workTitle: "V世代",
    move: ["BV1H51DYvEdV", "BV1xP1UYeE8G"],
  },
  {
    externalId: "9a1d7eb4-24fa-4fa8-ad11-c87fca980166",
    date: "2024-09-27", title: "闲聊回答一下问题~", duration: 18298,
    keep: ["BV12nxceBESt", "BV12pxceTESm", "BV12pxceTEpt"],
    nextDate: "2024-09-28", nextStart: "19:00", nextTitle: "干啥都行",
    nextDuration: 18219, nextTags: [], workTitle: "弹丸论破ANOTHER~另一个绝望学院~",
    move: ["BV1PQxieNEYC", "BV1fwxqe4EAH", "BV1fwxqe4Ewi"],
  },
];

const durationFixes = [
  { externalId: "cccc3b64-96eb-4644-97de-c015624af9a8", date: "2026-07-30", duration: 21752 },
  { externalId: "d720e4f9-b92a-40d0-af04-d48229955f2e", date: "2026-10-03", duration: 20920 },
];

type Stream = {
  id: string;
  stream_date: string;
  start_time: string | null;
  duration_sec: number | null;
  title: string;
  quick_tags_json: string;
  status: string;
};
type Video = { bvid: string; work_anchors_json: string };
type Work = { work_id: string; title: string; aliases_json: string };
type Change = { description: object; apply: (now: string) => void };

function parseArgs(args: string[]) {
  let path: string | undefined;
  let mode: string | undefined;
  while (args.length) {
    const arg = args.shift();
    if (arg === "--db" && path === undefined) {
      path = args.shift();
      if (!path || path.startsWith("--")) throw new Error("--db 需要指定路径");
    } else if ((arg === "--dry-run" || arg === "--apply") && mode === undefined) {
      mode = arg;
    } else {
      throw new Error(`无效或重复的参数 ${arg}。用法: [--db <path>] [--dry-run | --apply]`);
    }
  }
  return { path: resolve(path ?? "./data/midori.sqlite"), apply: mode === "--apply" };
}

function searchText(title: string, quickTags: string[], works: Work[]) {
  return buildStreamSearchText({
    title, quickTags,
    workTitles: works.map(work => work.title),
    workAliases: works.flatMap(work => {
      const aliases: unknown = JSON.parse(work.aliases_json);
      return Array.isArray(aliases) ? aliases.filter(value => typeof value === "string") : [];
    }),
  });
}

function anchoredWorkIds(videos: Video[]) {
  const ids = new Set<string>();
  for (const video of videos) {
    const anchors = JSON.parse(video.work_anchors_json);
    if (!anchors || typeof anchors !== "object" || Array.isArray(anchors)) {
      throw new Error(`录播 ${video.bvid} 的作品锚点格式无效`);
    }
    for (const [id, anchor] of Object.entries<{ level?: number } | null>(anchors)) {
      if (anchor?.level && anchor.level <= 4) ids.add(id);
    }
  }
  return ids;
}

function plan(db: Database): Change[] {
  const find = db.query<Stream, [string]>("SELECT * FROM streams WHERE external_live_id = ?");
  const videos = db.query<Video, [string]>("SELECT bvid, work_anchors_json FROM stream_videos WHERE stream_id = ?");
  const links = db.query<Work, [string]>(`
    SELECT work_id, title, aliases_json FROM stream_works
    JOIN works ON works.id = stream_works.work_id
    WHERE stream_id = ? ORDER BY sort_order, work_id
  `);
  const changes: Change[] = [];

  function original(externalId: string, date: string) {
    const row = find.get(externalId);
    if (row?.stream_date !== date) throw new Error(`缺少预期场次 ${date} (${externalId}) 或日期不符`);
    return row;
  }

  for (const rule of splits) {
    const row = original(rule.externalId, rule.date);
    const nextExternalId = `${rule.externalId}:split:${rule.nextDate}`;
    const next = find.get(nextExternalId);
    const oldVideos = videos.all(row.id);
    const newVideos = next ? videos.all(next.id) : [];
    const oldBvids = new Set(oldVideos.map(video => video.bvid));
    const newBvids = new Set(newVideos.map(video => video.bvid));
    if (!rule.keep.every(bvid => oldBvids.has(bvid) && !newBvids.has(bvid)) ||
        !rule.move.every(bvid => next ? newBvids.has(bvid) && !oldBvids.has(bvid) : oldBvids.has(bvid))) {
      throw new Error(`${rule.date} 拆分所需录播缺失或分布不符`);
    }

    const oldLinks = links.all(row.id);
    const anchors = anchoredWorkIds((next ? newVideos : oldVideos).filter(video => rule.move.includes(video.bvid)));
    const shouldMove = (work: Work) => work.title === rule.workTitle || anchors.has(work.work_id);
    const movingWorks = oldLinks.filter(shouldMove);
    const nextTags = JSON.stringify(rule.nextTags);
    if (next) {
      if (row.title !== rule.title || row.duration_sec !== rule.duration || row.quick_tags_json !== "[]" ||
          next.stream_date !== rule.nextDate || next.start_time !== rule.nextStart ||
          next.title !== rule.nextTitle || next.duration_sec !== rule.nextDuration || next.quick_tags_json !== nextTags ||
          movingWorks.length || !links.all(next.id).some(shouldMove)) {
        throw new Error(`${nextExternalId} 已存在，但拆分结果与规则不符`);
      }
      continue;
    }
    if (!movingWorks.length) throw new Error(`${rule.date} 找不到待迁移作品《${rule.workTitle}》或对应锚点`);

    const retainedAnchors = anchoredWorkIds(oldVideos.filter(video => !rule.move.includes(video.bvid)));
    if (movingWorks.some(work => retainedAnchors.has(work.work_id))) {
      throw new Error(`${rule.date} 的待迁移作品在两日录播上均有锚点，需要人工核对`);
    }
    const oldSearch = searchText(rule.title, [], oldLinks.filter(work => !shouldMove(work)));
    const newSearch = searchText(rule.nextTitle, rule.nextTags, movingWorks);
    changes.push({
      description: {
        externalLiveId: rule.externalId,
        update: { date: rule.date, title: rule.title, durationSec: [row.duration_sec, rule.duration], quickTags: [] },
        insert: {
          externalLiveId: nextExternalId, date: rule.nextDate, startTime: rule.nextStart,
          title: rule.nextTitle, durationSec: rule.nextDuration, quickTags: rule.nextTags, status: row.status,
        },
        keepVideos: rule.keep, moveVideos: rule.move, moveWorks: movingWorks.map(work => work.title),
      },
      apply(now) {
        const nextId = crypto.randomUUID();
        db.run(`
          INSERT INTO streams (id, external_live_id, stream_date, start_time, title, duration_sec,
            quick_tags_json, status, search_text, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `, [nextId, nextExternalId, rule.nextDate, rule.nextStart, rule.nextTitle, rule.nextDuration,
          nextTags, row.status, newSearch, now, now]);
        db.run(`
          UPDATE streams SET title = ?, duration_sec = ?, quick_tags_json = '[]', search_text = ?, updated_at = ?
          WHERE id = ?
        `, [rule.title, rule.duration, oldSearch, now, row.id]);
        for (const bvid of rule.move) {
          db.run("UPDATE stream_videos SET stream_id = ?, updated_at = ? WHERE stream_id = ? AND bvid = ?",
            [nextId, now, row.id, bvid]);
        }
        for (const work of movingWorks) {
          db.run("UPDATE stream_works SET stream_id = ?, updated_at = ? WHERE stream_id = ? AND work_id = ?",
            [nextId, now, row.id, work.work_id]);
        }
      },
    });
  }

  for (const rule of durationFixes) {
    const row = original(rule.externalId, rule.date);
    if (row.duration_sec === rule.duration) continue;
    changes.push({
      description: { externalLiveId: rule.externalId, date: rule.date, durationSec: [row.duration_sec, rule.duration] },
      apply(now) {
        db.run("UPDATE streams SET duration_sec = ?, updated_at = ? WHERE id = ?", [rule.duration, now, row.id]);
      },
    });
  }
  return changes;
}

function main() {
  const { path, apply } = parseArgs(process.argv.slice(2));
  const db = new Database(path, apply ? { readwrite: true, create: false } : { readonly: true });
  try {
    db.exec("PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON");
    const version = () => db.query<{ data_version: number }, []>("PRAGMA data_version").get()!.data_version;
    const before = version();
    const changes = db.transaction(() => plan(db))();
    console.log(`${apply ? "apply" : "dry-run"} ${path} · ${changes.length} 项修正`);
    for (const change of changes) console.log(JSON.stringify(change.description));
    if (!apply || changes.length === 0) return;

    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const backup = `${path}.bak-anomalous-duration-${timestamp}-${crypto.randomUUID()}`;
    db.run("VACUUM INTO ?", [backup]);
    console.log(`备份 ${backup}`);

    db.transaction(() => {
      // VACUUM INTO runs outside the write transaction. Reject concurrent commits across that gap.
      if (version() !== before) throw new Error("数据库在备份期间发生并发写入，请重试");
      const now = new Date().toISOString();
      for (const change of changes) change.apply(now);
      if (plan(db).length) throw new Error("事务内复核仍有待修正项");
    }).immediate();
    console.log(`已提交 ${changes.length} 项修正`);
  } finally {
    db.close();
  }
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
