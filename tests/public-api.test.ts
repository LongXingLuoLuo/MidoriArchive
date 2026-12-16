import { expect, it } from "bun:test";
import { app } from "../src/server/index";
import { createTestDb } from "./helpers/testDb";

it("returns normalized live covers or null for published streams", async () => {
  const db = createTestDb();
  try {
    db.sqlite.exec(`
      INSERT INTO streams(id,title,status,stream_date,external_live_id,created_at,updated_at) VALUES
        ('covered','Covered','published','2026-01-03','live-covered','t','t'),
        ('empty','Empty','published','2026-01-02','live-empty','t','t'),
        ('missing','Missing','published','2026-01-01','live-missing','t','t');
      INSERT INTO live_sessions(live_id,source,streamer_uid,title,cover_url,start_ms,stream_date,start_time,created_at,updated_at) VALUES
        ('live-covered','tracker','42','Covered','  http://i0.hdslb.com/bfs/live/cover.jpg@320w_180h.webp  ',0,'2026-01-03','20:00','t','t'),
        ('live-empty','tracker','42','Empty','',0,'2026-01-02','20:00','t','t');
    `);
    const response = await app.request("/api/public/streams", {}, { db: db.db, sqlite: db.sqlite });
    expect(response.status).toBe(200);
    const { items } = await response.json() as { items: Array<{ id: string; liveCoverUrl: string | null }> };
    expect(items.map(({ id, liveCoverUrl }) => ({ id, liveCoverUrl }))).toEqual([
      { id: "covered", liveCoverUrl: "https://i0.hdslb.com/bfs/live/cover.jpg" },
      { id: "empty", liveCoverUrl: null },
      { id: "missing", liveCoverUrl: null },
    ]);
  } finally { db.close(); }
});

it("aggregates stream activity independently of date and month filters", async () => {
  const db = createTestDb();
  try {
    db.sqlite.exec(`
      INSERT INTO streams(id,title,status,stream_date,start_time,duration_sec,quick_tags_json,search_text,created_at,updated_at) VALUES
        ('old','Old','published','2025-12-31','20:00',120,'["歌回"]','music old','a','t'),
        ('early','Early','published','2026-01-02','10:00',NULL,'["歌回"]','music early','a','t'),
        ('late','Late','published','2026-01-02','20:00',300,'["歌回"]','music late','b','t'),
        ('other','Other','published','2026-02-03','20:00',60,'["杂谈"]','other','a','t'),
        ('draft','Draft','draft','2026-03-01','20:00',100,'[]','draft','a','t');
      INSERT INTO stream_videos(id,stream_id,bvid,title,uploader_name,availability,created_at,updated_at) VALUES
        ('v-old','old','BV0000000010','Old video','u','active','a','t'),
        ('v-late','late','BV0000000011','Late video','u','active','a','t'),
        ('v-other','other','BV0000000012','Broken video','u','broken','a','t');
    `);
    const get = async (query = "") => {
      const response = await app.request(`/api/public/streams${query}`, {}, { db: db.db, sqlite: db.sqlite });
      expect(response.status).toBe(200);
      return await response.json() as any;
    };
    const activityDays = [
      { date: "2025-12-31", streamCount: 1, totalDurationSec: 120, hasActiveVideo: true, topTitle: "Old", streamIds: ["old"] },
      { date: "2026-01-02", streamCount: 2, totalDurationSec: 300, hasActiveVideo: true, topTitle: "Late", streamIds: ["late", "early"] },
      { date: "2026-02-03", streamCount: 1, totalDurationSec: 60, hasActiveVideo: false, topTitle: "Other", streamIds: ["other"] },
    ];
    expect((await get()).activityDays).toEqual(activityDays);
    for (const query of ["?date=2026-01-02", "?month=2026-01", "?month=2026-01&date=2026-01-02"]) {
      const result = await get(query);
      expect(result.total).toBe(2);
      expect(result.items.map((item: { id: string }) => item.id)).toEqual(["late", "early"]);
      expect(result.activityDays).toEqual(activityDays);
    }
    const active = await get("?hasActiveVideo=1&month=2026-01");
    expect(active.total).toBe(1);
    expect(active.items.map((item: { id: string }) => item.id)).toEqual(["late"]);
    expect(active.activityDays).toEqual([
      activityDays[0],
      { ...activityDays[1], streamCount: 1, streamIds: ["late"] },
    ]);
    expect((await get("?hasActiveVideo=true")).activityDays).toEqual(active.activityDays);
    expect((await get("?q=music&quickTag=歌回")).activityDays).toEqual(activityDays.slice(0, 2));
    expect((await get("?date=invalid")).activityDays).toEqual(activityDays);
  } finally { db.close(); }
});

it("publishes only safe archives, statistics, anchors and calendar results", async () => {
  const db = createTestDb();
  try {
    for (const [i, category] of ["game", "movie", "series", "anime", "other"].entries()) {
      db.sqlite.prepare("INSERT INTO works(id,slug,title,category,search_text,created_at,updated_at) VALUES(?,?,?,?,?,?,?)")
        .run(`w${i}`, `w${i}`, `Work ${i}`, category, `work ${i}`, "t", "t");
    }
    db.sqlite.exec("UPDATE works SET status='paused', progress_summary='第三章' WHERE id='w0'; UPDATE works SET status='completed' WHERE id='w1'");
    for (const [id, status, date, tags] of [["p", "published", "2026-01-01", '["歌回"]'], ["p2", "published", "2026-01-02", '["杂谈"]'], ["d", "draft", "2026-01-03", '["歌回"]'], ["a", "archived", "2026-01-04", "[]"]]) {
      db.sqlite.prepare("INSERT INTO streams(id,title,status,stream_date,quick_tags_json,search_text,ai_draft_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)")
        .run(id, id, status, date, tags, id, "secret", "t", "t");
      db.sqlite.prepare("INSERT INTO stream_works(stream_id,work_id,created_at,updated_at) VALUES(?,?,?,?)").run(id, "w0", "t", "t");
    }
    db.sqlite.exec(`INSERT INTO stream_videos(id,stream_id,bvid,title,uploader_name,availability,work_anchors_json,chapter_notes_json,created_at,updated_at) VALUES
      ('v0','p','BV0000000000','broken','u','broken','{}',NULL,'a','t'),
      ('v1','p','BV0000000001','good','u','active','{"w0":{"level":3,"page":2,"startSec":4}}','{"authorName":"hidden","authorUid":"42","items":[]}','b','t'),
      ('v2','p','BV0000000002','blocked','u','active','{}',NULL,'c','t'),
      ('v3','d','BV0000000003','draft','u','active','{}',NULL,'c','t');
      INSERT INTO blocklist(target_type,target_value,created_at) VALUES ('uid','42','t'),('bvid','BV0000000002','t');
      INSERT INTO clips(id,bvid,work_id,title,uploader_name,uploader_uid,created_at,updated_at) VALUES
      ('c','BV0000000004','w1','clip','u',NULL,'t','t'),
      ('hidden','BV0000000005','w1','blocked','u','42','t','t'),
      ('hidden2','BV0000000002','w1','blocked bv','u',NULL,'t','t'),
      ('draftclip','BV0000000006','w1','draft clip','u',NULL,'t','t');
      UPDATE clips SET stream_id='d' WHERE id='draftclip';
      INSERT INTO stream_videos(id,stream_id,bvid,title,uploader_name,uploader_uid,created_at,updated_at) VALUES
      ('hidden-video','p','BV0000000007','blocked uid','u','42','t','t');`);
    const get = async (path: string) => {
      const r = await app.request(`/api/public${path}`, {}, { db: db.db, sqlite: db.sqlite });
      return { status: r.status, body: await r.json() as any };
    };
    const list = (await get("/works?category=game")).body;
    expect(list.counts).toEqual({ all: 5, game: 1, movie: 1, series: 1, anime: 1, video_series: 0, other: 1 });
    expect(list.statusCounts).toEqual({ all: 5, paused: 1, completed: 1, in_progress: 3, recurring: 0 });
    expect(list.items[0]).toMatchObject({ status: "paused", progressSummary: "第三章" });
    const game = (await get("/works?group=game&status=completed")).body;
    expect(game.items).toHaveLength(0);
    expect(game.counts).toMatchObject({ all: 1, game: 1, movie: 0 });
    expect(game.statusCounts).toMatchObject({ all: 1, paused: 1 });
    const watch = (await get("/works?group=watch")).body;
    expect(watch.counts).toMatchObject({ all: 4, game: 0, movie: 1 });
    expect(watch.statusCounts).toMatchObject({ all: 4, paused: 0, completed: 1 });
    expect((await get("/works/w0")).body.item.work.progressSummary).toBe("第三章");
    expect(list.items[0]).toMatchObject({ streamCount: 2, activeVideoStreamCount: 1, firstStreamDate: "2026-01-01", latestStreamDate: "2026-01-02" });
    expect((await get("/works?hasActiveVideo=1")).body.items).toHaveLength(1);
    expect((await get("/works/w1")).body.item.clips).toHaveLength(1);
    const work = (await get("/works/w0")).body.item;
    expect(work.streams.map((x: any) => x.streamId)).toEqual(["p", "p2"]);
    expect(work.streams[0]).toMatchObject({ primaryAnchor: { level: 3, page: 2, startSec: 4 }, primaryVideo: { id: "v1", chapterNotes: null }, videos: [{ id: "v1" }, { id: "v0" }] });
    expect(work.streams[1].primaryAnchor).toBeNull();
    for (const level of [1, 2, 4]) {
      db.sqlite.prepare("UPDATE stream_videos SET work_anchors_json=? WHERE id='v1'")
        .run(JSON.stringify(level === 4 ? {} : { w0: { level } }));
      expect((await get("/works/w0")).body.item.streams[0].primaryAnchor).toEqual({ level });
    }
    const stream = (await get("/streams/p")).body.item;
    expect(stream.aiDraftJson).toBeUndefined();
    expect(stream.works[0].work.streamCount).toBe(2);
    for (const id of ["d", "a", "missing"]) expect((await get(`/streams/${id}`)).status).toBe(404);
    const calendar = (await get("/streams?month=2026-01&quickTag=歌回")).body;
    expect(calendar.total).toBe(1);
    expect(calendar.calendarDays).toMatchObject([{ date: "2026-01-01", streamCount: 1, hasActiveVideo: true, streamIds: ["p"] }]);
  } finally { db.close(); }
});

it("sorts works by first published stream date and keeps unlinked works last", async () => {
  const db = createTestDb();
  try {
    db.sqlite.exec(`
      INSERT INTO works(id,slug,title,category,search_text,created_at,updated_at) VALUES
        ('early','early','Early','series','early','t','a'),
        ('late','late','Late','series','late','t','a'),
        ('tie-old','tie-old','Tie old','series','tie old','t','a'),
        ('tie-new','tie-new','Tie new','series','tie new','t','b'),
        ('none-old','none-old','None old','series','none old','t','a'),
        ('none-new','none-new','None new','series','none new','t','z');
      INSERT INTO streams(id,title,status,stream_date,search_text,created_at,updated_at) VALUES
        ('s1','s1','published','2026-01-01','s1','t','t'),
        ('s2','s2','published','2026-02-01','s2','t','t'),
        ('s3','s3','published','2026-03-01','s3','t','t'),
        ('draft','draft','draft','2026-04-01','draft','t','t');
      INSERT INTO stream_works(stream_id,work_id,created_at,updated_at) VALUES
        ('s1','early','t','t'),('s3','early','t','t'),
        ('s2','late','t','t'),('s2','tie-old','t','t'),('s2','tie-new','t','t'),
        ('s3','tie-old','t','t'),('s3','tie-new','t','t'),
        ('draft','none-new','t','t');
    `);
    const get = async (query: string) => {
      const response = await app.request(`/api/public/works${query}`, {}, { db: db.db, sqlite: db.sqlite });
      expect(response.status).toBe(200);
      return (await response.json() as any).items as Array<{ id: string; firstStreamDate: string | null }>;
    };
    const desc = await get("");
    const asc = await get("?sort=asc");
    expect(desc.map(item => item.id)).toEqual(["tie-new", "tie-old", "late", "early", "none-new", "none-old"]);
    expect(asc.map(item => item.id)).toEqual(["early", "late", "tie-old", "tie-new", "none-new", "none-old"]);
    expect(desc.slice(-2).map(item => item.firstStreamDate)).toEqual([null, null]);
    expect(asc.slice(-2).map(item => item.firstStreamDate)).toEqual([null, null]);
  } finally { db.close(); }
});

it("selects the relevant multipart anchor and excludes fully unrelated streams from work recording counts", async () => {
  const db = createTestDb();
  try {
    db.sqlite.exec(`
      INSERT INTO works(id,slug,title,category,search_text,created_at,updated_at) VALUES
        ('relevant','relevant','Relevant','series','relevant','t','t'),
        ('excluded','excluded','Excluded','series','excluded','t','t');
      INSERT INTO streams(id,title,status,stream_date,search_text,created_at,updated_at) VALUES
        ('multipart','Multipart','published','2026-01-01','multipart','t','t');
      INSERT INTO stream_works(stream_id,work_id,created_at,updated_at) VALUES
        ('multipart','relevant','t','t'),('multipart','excluded','t','t');
      INSERT INTO stream_videos(id,stream_id,bvid,title,uploader_name,uploader_uid,part_index,work_anchors_json,created_at,updated_at) VALUES
        ('full','multipart','BV0000000004','Full','Up','42',NULL,'{"relevant":{"level":4},"excluded":{"level":0}}','a','t'),
        ('p3','multipart','BV0000000003','Part 3','Up','42',3,'{"relevant":{"level":0},"excluded":{"level":0}}','b','t'),
        ('p2','multipart','BV0000000002','Part 2','Up','42',2,'{"relevant":{"level":3,"page":2,"startSec":84},"excluded":{"level":0}}','c','t'),
        ('p1','multipart','BV0000000001','Part 1','Up','42',1,'{"relevant":{"level":0},"excluded":{"level":0}}','d','t');
    `);
    const get = async (path: string) => {
      const r = await app.request(`/api/public${path}`, {}, { db: db.db, sqlite: db.sqlite });
      expect(r.status).toBe(200);
      return await r.json() as any;
    };

    const relevant = (await get("/works/relevant")).item;
    expect(relevant.streams).toMatchObject([{
      streamId: "multipart",
      hasActiveVideo: true,
      primaryVideo: { id: "p2", partIndex: 2 },
      primaryAnchor: { level: 3, page: 2, startSec: 84 },
    }]);
    expect(relevant.work.activeVideoStreamCount).toBe(1);

    const excluded = (await get("/works/excluded")).item;
    expect(excluded.streams).toMatchObject([{
      streamId: "multipart", hasActiveVideo: false, primaryVideo: null, primaryAnchor: null,
    }]);
    expect(excluded.work).toMatchObject({ streamCount: 1, activeVideoStreamCount: 0 });

    const { items } = await get("/works");
    expect(items).toHaveLength(2);
    expect(items).toEqual(expect.arrayContaining([
      expect.objectContaining({ slug: "relevant", streamCount: 1, activeVideoStreamCount: 1 }),
      expect.objectContaining({ slug: "excluded", streamCount: 1, activeVideoStreamCount: 0 }),
    ]));
    expect((await get("/works?hasActiveVideo=1")).items.map((item: { slug: string }) => item.slug)).toEqual(["relevant"]);
  } finally { db.close(); }
});

it("creates and queries commentary and video_series works across counts, search, details, and episodeEnd progress", async () => {
  const db = createTestDb();
  try {
    const adminReq = async (method: string, path: string, body?: unknown, expected = 201) => {
      const response = await app.request(`/api/admin${path}`, {
        method,
        ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
      }, { db: db.db, sqlite: db.sqlite, DEV_BYPASS_ACCESS: "true" });
      const data = await response.json() as any;
      expect(response.status, JSON.stringify(data)).toBe(expected);
      return data;
    };
    const getPublic = async (path: string) => {
      const response = await app.request(`/api/public${path}`, {}, { db: db.db, sqlite: db.sqlite });
      expect(response.status).toBe(200);
      return await response.json() as any;
    };

    const anime = (await adminReq("POST", "/works", { title: "番剧样本", category: "anime" })).item;
    const game = (await adminReq("POST", "/works", { title: "游戏样本", category: "game", progressSummary: "第三关" })).item;
    const commentary = (await adminReq("POST", "/works", {
      title: "十万个为什么解说",
      aliases: ["深度影评系列"],
      category: "movie",
      isCommentary: true,
      totalEpisodes: 10,
    })).item;
    const videoSeries = (await adminReq("POST", "/works", {
      title: "周末杂谈视频系列",
      aliases: ["WeekendVlog"],
      category: "video_series",
      totalEpisodes: 6,
    })).item;

    const stream = (await adminReq("POST", "/streams", {
      title: "解说与视频系列回看",
      streamDate: "2026-05-01",
      status: "published",
      works: [
        { workId: commentary.id, episodeEnd: 4, progressNote: "EP3-4" },
        { workId: videoSeries.id, episodeEnd: 2 },
      ],
    })).item;
    expect(stream.id).toBeTruthy();

    const expectedFullCounts = {
      all: 4, game: 1, movie: 1, series: 0, anime: 1, video_series: 1, other: 0,
    };
    expect((await getPublic("/works")).counts).toEqual(expectedFullCounts);
    expect((await getPublic("/works?group=watch")).counts).toEqual({
      ...expectedFullCounts,
      all: 3,
      game: 0,
    });
    expect((await getPublic("/works?group=game")).counts).toEqual({
      all: 1, game: 1, movie: 0, series: 0, anime: 0, video_series: 0, other: 0,
    });

    for (const value of ["0", "false"]) {
      const filtered = await getPublic(`/works?group=watch&includeCommentary=${value}`);
      expect(filtered.items.map((x: any) => x.id)).toEqual([videoSeries.id, anime.id]);
      expect(filtered.counts.movie).toBe(1);
      expect((await getPublic(`/works?category=movie&includeCommentary=${value}`)).items).toEqual([]);
    }
    const streamSummary = (await getPublic("/streams")).items.find((x: any) => x.id === stream.id);
    expect(streamSummary.works).toMatchObject([
      { id: commentary.id, isCommentary: true },
      { id: videoSeries.id, isCommentary: false },
    ]);

    const commentaryList = await getPublic("/works?category=movie");
    expect(commentaryList.counts).toEqual(expectedFullCounts);
    expect(commentaryList.items).toHaveLength(1);
    expect(commentaryList.items[0]).toMatchObject({
      id: commentary.id,
      category: "movie",
      isCommentary: true,
      currentEpisode: 4,
      totalEpisodes: 10,
      progressSummary: null,
      streamCount: 1,
    });

    const seriesList = await getPublic("/works?category=video_series");
    expect(seriesList.counts).toEqual(expectedFullCounts);
    expect(seriesList.items).toHaveLength(1);
    expect(seriesList.items[0]).toMatchObject({
      id: videoSeries.id,
      category: "video_series",
      currentEpisode: 2,
      totalEpisodes: 6,
      progressSummary: null,
      streamCount: 1,
    });

    expect((await getPublic("/works?q=深度影评")).items.map((x: any) => x.id)).toEqual([commentary.id]);
    expect((await getPublic("/works?group=watch&category=video_series&q=WeekendVlog")).items.map((x: any) => x.id)).toEqual([videoSeries.id]);
    expect((await getPublic("/works?category=movie&q=WeekendVlog")).items).toHaveLength(0);
    expect(anime.id && game.id).toBeTruthy();

    const commentaryDetail = (await getPublic(`/works/${commentary.slug}`)).item;
    expect(commentaryDetail.work).toMatchObject({
      id: commentary.id,
      category: "movie",
      isCommentary: true,
      currentEpisode: 4,
      totalEpisodes: 10,
      progressSummary: null,
    });
    expect(commentaryDetail.streams).toMatchObject([
      { streamId: stream.id, episodeEnd: 4, progressNote: "EP3-4" },
    ]);

    const seriesDetail = (await getPublic(`/works/${videoSeries.slug}`)).item;
    expect(seriesDetail.work).toMatchObject({
      id: videoSeries.id,
      category: "video_series",
      currentEpisode: 2,
      totalEpisodes: 6,
      progressSummary: null,
    });
    expect(seriesDetail.streams).toMatchObject([
      { streamId: stream.id, episodeEnd: 2, progressNote: null },
    ]);
  } finally { db.close(); }
});
