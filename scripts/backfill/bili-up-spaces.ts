import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { renderSVG, renderUnicode } from "uqr";
import { generateBilibiliQrCode } from "../../src/server/services/bilibiliAuth";
import type { UpSpaceArchive } from "./types";

const mixinKeyEncTab = [46,47,18,2,53,8,23,32,15,50,10,31,58,3,45,35,27,43,5,49,33,9,42,19,29,28,14,39,12,38,41,13,37,48,7,16,24,55,40,61,26,17,0,1,60,51,30,4,22,25,54,21,56,59,6,63,57,62,11,36,20,34,44,52];
export function signWbiParams(params: Record<string, string | number>, imgKey: string, subKey: string, wts = Math.floor(Date.now() / 1000)): Record<string, string> {
  const keys = imgKey + subKey;
  const mixin = mixinKeyEncTab.map(i => keys[i] ?? "").join("").slice(0, 32);
  const values: Record<string, string> = {};
  for (const [key, value] of Object.entries({ ...params, wts }).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) values[key] = String(value).replace(/[!'()*]/g, "");
  const query = Object.entries(values).map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`).join("&");
  return { ...values, w_rid: createHash("md5").update(query + mixin).digest("hex") };
}
export function parseDurationLength(length: string): number {
  if (!/^\d+:\d{2}(?::\d{2})?$/.test(length)) return 0;
  const parts = length.split(":").map(Number);
  if (parts.slice(1).some(n => n >= 60)) return 0;
  return parts.reduce ( (a, b) => a * 60 + b, 0);
}
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
type Api<T> = { code: number; message?: string; data?: T };
async function json<T>(response: Response): Promise<Api<T>> {
  if (!response.ok) throw new Error(`Bilibili HTTP ${response.status}`);
  return await response.json() as Api<T>;
}
function cookieValues(response: Response, redirect: string): Record<string, string> {
  const result: Record<string, string> = {};
  const headers = response.headers.getSetCookie();
  for (const header of headers) {
    const pair = header.split(";", 1)[0]!;
    const i = pair.indexOf("=");
    if (i > 0) result[pair.slice(0, i)] = pair.slice(i + 1);
  }
  if (redirect) for (const [key, value] of new URL(redirect).searchParams) if (!result[key]) result[key] = encodeURIComponent(value);
  return result;
}
async function pollAndFetch(dir: string, uids: string[]) {
  const qrPath = join(dir, ".bili-qr.json");
  const qr = JSON.parse(await readFile(qrPath, "utf8")) as { qrcodeKey: string };
  let cookies: Record<string, string>;
  for (;;) {
    const response = await fetch(`https://passport.bilibili.com/x/passport-login/web/qrcode/poll?qrcode_key=${encodeURIComponent(qr.qrcodeKey)}`);
    const body = await json<{ code: number; url?: string }>(response);
    if (body.code !== 0 || !body.data) throw new Error("QR polling failed");
    if (body.data.code === 0) { cookies = cookieValues(response, body.data.url ?? ""); break; }
    if (body.data.code === 86038) { await rm(qrPath, { force: true }); throw new Error("QR code expired"); }
    if (body.data.code !== 86101 && body.data.code !== 86090) throw new Error(`QR polling code ${body.data.code}`);
    await sleep(2000);
  }
  try {
    await rm(qrPath, { force: true });
    if (!cookies.SESSDATA || !cookies.bili_jct || !cookies.DedeUserID) throw new Error("QR login did not provide required cookies");
    const spi = await json<{ b_3: string; b_4: string }>(await fetch("https://api.bilibili.com/x/frontend/finger/spi"));
    if (spi.code !== 0 || !spi.data?.b_3 || !spi.data.b_4) throw new Error("Could not obtain buvid cookies");
    cookies.buvid3 = spi.data.b_3; cookies.buvid4 = spi.data.b_4;
    const cookie = ["SESSDATA", "bili_jct", "DedeUserID", "buvid3", "buvid4"].map(k => `${k}=${cookies[k]}`).join("; ");
    const headers = { Cookie: cookie, Referer: "https://space.bilibili.com/", "User-Agent": "Mozilla/5.0" };
    const nav = await json<{ wbi_img: { img_url: string; sub_url: string } }>(await fetch("https://api.bilibili.com/x/web-interface/nav", { headers }));
    if (nav.code !== 0 || !nav.data?.wbi_img) throw new Error("Could not obtain WBI keys");
    const key = (url: string) => new URL(url).pathname.split("/").pop()!.split(".")[0]!;
    const imgKey = key(nav.data.wbi_img.img_url), subKey = key(nav.data.wbi_img.sub_url);
    let lastRequest = 0;
    for (const uid of uids) {
      const archives: UpSpaceArchive[] = [];
      for (let pn = 1; ; pn++) {
        let data: { list: { vlist: Array<{ bvid: string; title: string; pic: string; length: string; created: number; mid: number; author: string }> }; page: { count: number } } | undefined;
        for (let attempt = 0; attempt < 5; attempt++) {
          await sleep(Math.max(0, 1500 - (Date.now() - lastRequest)));
          const params = signWbiParams({ mid: uid, ps: 50, pn, tid: 0, order: "pubdate" }, imgKey, subKey);
          lastRequest = Date.now();
          const response = await fetch(`https://api.bilibili.com/x/space/wbi/arc/search?${new URLSearchParams(params)}`, { headers });
          if (response.status === 429) { await sleep(1500 * 2 ** attempt); continue; }
          const body = await json<typeof data>(response);
          if (body.code === -352) throw new Error("Bilibili -352 risk control; aborting");
          if (body.code === -509 || body.code === -412) { await sleep(1500 * 2 ** attempt); continue; }
          if (body.code !== 0 || !body.data) throw new Error(`Bilibili archive error ${body.code}`);
          data = body.data; break;
        }
        if (!data) throw new Error(`Rate limit retries exhausted for ${uid}`);
        for (const v of data.list.vlist) if (v.created >= Date.parse("2022-06-01T00:00:00Z") / 1000) archives.push({ bvid: v.bvid, title: v.title, pic: v.pic, length: v.length, durationSec: parseDurationLength(v.length), created: v.created, mid: String(v.mid), author: v.author });
        if (!data.list.vlist.length || pn * 50 >= data.page.count || data.list.vlist.some(v => v.created < Date.parse("2022-06-01T00:00:00Z") / 1000)) break;
      }
      await writeFile(join(dir, `up-archives-${uid}.json`), JSON.stringify(archives, null, 2));
      console.log(`${uid}: ${archives.length} archives`);
    }
  } finally {
    if (cookies.bili_jct) {
      try {
        const response = await fetch("https://passport.bilibili.com/login/exit/v2", { method: "POST", headers: { Cookie: Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join("; "), "Content-Type": "application/x-www-form-urlencoded", Referer: "https://www.bilibili.com/" }, body: new URLSearchParams({ biliCSRF: decodeURIComponent(cookies.bili_jct) }) });
        const body = await json<unknown>(response);
        if (body.code !== 0) throw new Error(`logout code ${body.code}`);
      } catch { console.error("Bilibili logout failed; revoke the disposable session manually."); process.exitCode = 1; }
    } else { console.error("Missing CSRF cookie; revoke the disposable session manually."); process.exitCode = 1; }
  }
}
async function main() {
  const args = process.argv.slice(2);
  const value = (flag: string) => { const i = args.indexOf(flag); if (i < 0) return undefined; if (!args[i + 1] || args[i + 1]!.startsWith("--")) throw new Error(`Missing ${flag} value`); return args[i + 1]; };
  const dir = value("--dir") ?? "data/backfill/cache";
  await mkdir(dir, { recursive: true });
  if (args.includes("--qr") && !args.includes("--poll-and-fetch")) {
    const qr = await generateBilibiliQrCode();
    await writeFile(join(dir, ".bili-qr.json"), JSON.stringify({ ...qr, createdAt: new Date().toISOString() }), { mode: 0o600 });
    await writeFile(join(dir, "bili-qr.html"), `<!doctype html><meta charset="utf-8"><title>Bilibili QR</title>${renderSVG(qr.url)}`);
    console.log(join(dir, "bili-qr.html"), "\n", qr.url, "\n", renderUnicode(qr.url));
  } else if (args.includes("--poll-and-fetch") && !args.includes("--qr")) {
    const uids = (value("--uids") ?? "94009831,1390326762,39696185").split(",");
    if (uids.some(uid => !/^\d+$/.test(uid))) throw new Error("Invalid UIDs");
    await pollAndFetch(dir, uids);
  } else throw new Error("Specify --qr or --poll-and-fetch");
}
if (import.meta.main) main().catch(error => { console.error(error); process.exitCode = 1; });
