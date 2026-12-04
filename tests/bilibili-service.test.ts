import { afterEach, describe, expect, mock, test } from "bun:test";
import {
  BilibiliLookupError, fetchBilibiliUserProfile, fetchBilibiliVideoMetadata,
  setBilibiliFetcherForTest, setBilibiliVisitorCookieModeForTest,
} from "../src/server/services/bilibili";

const video = () => Response.json({ code: 0, data: { title: "标题", owner: { name: "主播", mid: 123 } } });
const spi = (suffix = "") => Response.json({ code: 0, data: { b_3: `three${suffix}`, b_4: `four${suffix}` } });
afterEach(() => setBilibiliFetcherForTest());

describe("Bilibili visitor cookies", () => {
  test("injected fetcher does not request visitor cookies by default", async () => {
    const fetcher = mock(async () => video());
    setBilibiliFetcherForTest(fetcher as unknown as typeof fetch);
    expect((await fetchBilibiliVideoMetadata("BV1")).title).toBe("标题");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  test("sends browser headers and reuses the visitor cookie", async () => {
    const fetcher = mock(async (url: string, _init?: RequestInit) => url.includes("/finger/spi") ? spi() : video());
    setBilibiliFetcherForTest(fetcher as unknown as typeof fetch);
    setBilibiliVisitorCookieModeForTest(true);
    await fetchBilibiliVideoMetadata("BV1");
    await fetchBilibiliVideoMetadata("BV2");
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(fetcher.mock.calls[0]![0]).toContain("/finger/spi");
    const headers = fetcher.mock.calls[1]![1]!.headers as Record<string, string>;
    expect(headers["User-Agent"]).toContain("Chrome/131.0.0.0");
    expect(headers.Cookie).toBe("buvid3=three; buvid4=four");
    expect(headers.Origin).toBe("https://www.bilibili.com");
    expect(headers.Referer).toBe("https://www.bilibili.com/");
  });

  test.each(["http", "code"])("refreshes and retries once after %s 412", async (kind) => {
    let fingers = 0;
    let views = 0;
    const fetcher = mock(async (url: string, _init?: RequestInit) => {
      if (url.includes("/finger/spi")) return spi(String(++fingers));
      if (++views === 1) return kind === "http" ? new Response(null, { status: 412 }) : Response.json({ code: -412 });
      return video();
    });
    setBilibiliFetcherForTest(fetcher as unknown as typeof fetch);
    setBilibiliVisitorCookieModeForTest(true);
    expect((await fetchBilibiliVideoMetadata("BV1")).title).toBe("标题");
    expect(fingers).toBe(2);
    expect(views).toBe(2);
    expect((fetcher.mock.calls[3]![1]!.headers as Record<string, string>).Cookie).toBe("buvid3=three2; buvid4=four2");
  });

  test("reports risk after the retry fails", async () => {
    const fetcher = mock(async (url: string) => url.includes("/finger/spi") ? spi() : new Response(null, { status: 412 }));
    setBilibiliFetcherForTest(fetcher as unknown as typeof fetch);
    setBilibiliVisitorCookieModeForTest(true);
    try {
      await fetchBilibiliVideoMetadata("BV1");
      throw new Error("expected failure");
    } catch (error) {
      expect(error).toBeInstanceOf(BilibiliLookupError);
      expect((error as BilibiliLookupError).status).toBe(502);
    }
    expect(fetcher).toHaveBeenCalledTimes(4);
  });

  test("falls back without a cookie when SPI fails", async () => {
    const fetcher = mock(async (url: string, _init?: RequestInit) => {
      if (url.includes("/finger/spi")) throw new Error("network failure");
      return video();
    });
    setBilibiliFetcherForTest(fetcher as unknown as typeof fetch);
    setBilibiliVisitorCookieModeForTest(true);
    expect((await fetchBilibiliVideoMetadata("BV1")).title).toBe("标题");
    expect((fetcher.mock.calls[1]![1]!.headers as Record<string, string>).Cookie).toBeUndefined();
  });

  test("deduplicates concurrent SPI requests and uses the profile referer", async () => {
    const fetcher = mock(async (url: string, _init?: RequestInit) => {
      if (url.includes("/finger/spi")) return spi();
      return Response.json({ code: 0, data: { card: { name: "用户" } } });
    });
    setBilibiliFetcherForTest(fetcher as unknown as typeof fetch);
    setBilibiliVisitorCookieModeForTest(true);
    await Promise.all([fetchBilibiliUserProfile("a b"), fetchBilibiliUserProfile("a b")]);
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect((fetcher.mock.calls[1]![1]!.headers as Record<string, string>).Referer).toBe("https://space.bilibili.com/a%20b");
  });
});
