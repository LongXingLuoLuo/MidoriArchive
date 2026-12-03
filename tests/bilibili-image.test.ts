import { describe, expect, it } from "bun:test";
import { AVATAR_IMAGE_PRESETS, COVER_IMAGE_PRESETS, buildBilibiliImageSourceSet, buildBilibiliImageUrl, isBilibiliBfsImageUrl, stripBilibiliImageParams } from "../src/shared/bilibiliImage";

const image = "https://i0.hdslb.com/bfs/archive/a.jpg";

describe("Bilibili image URLs", () => {
  it.each(["i0.hdslb.com", "i1.hdslb.com", "i2.hdslb.com", "archive.biliimg.com"])("recognizes %s", (host) => {
    expect(isBilibiliBfsImageUrl(`http://${host}/bfs/archive/a.jpg@480w.webp`)).toBe(true);
  });
  it.each([
    "https://i0.hdslb.com/bfs/a.gif", "https://i0.hdslb.com/bfs/a.jpg?x=1",
    "https://i0.hdslb.com/other/a.jpg", "https://example.com/bfs/a.jpg",
    "https://image.tmdb.org/bfs/a.jpg", "https://lain.bgm.tv/bfs/a.jpg", "/bfs/a.jpg",
  ])("leaves unsupported images unchanged: %s", (url) => {
    expect(isBilibiliBfsImageUrl(url)).toBe(false);
    expect(buildBilibiliImageUrl(url, { width: 100 })).toBe(url);
    expect(buildBilibiliImageSourceSet(url, { widths: [100], sizes: "100px" })).toBeNull();
  });
  it("normalizes and rebuilds existing variants", () => {
    const old = " http://i0.hdslb.com/bfs/archive/a.jpg@480w_270h_1c.webp ";
    expect(stripBilibiliImageParams(old)).toBe(image);
    expect(buildBilibiliImageUrl(old, {})).toBe(image);
    expect(buildBilibiliImageUrl(old, { width: 672 })).toBe(`${image}@672w`);
    expect(buildBilibiliImageUrl(old, { width: 96, height: 96, crop: true, shortEdge: true, quality: 80, format: "webp" })).toBe(`${image}@96w_96h_1c_1s_80q.webp`);
    expect(buildBilibiliImageUrl(old, { format: "avif" })).toBe(`${image}@.avif`);
  });
  it("builds aspect-preserving cover and square avatar sets", () => {
    const cover = buildBilibiliImageSourceSet(image, COVER_IMAGE_PRESETS.card)!;
    expect(cover.avifSrcSet).toContain(`${image}@672w.avif 672w`);
    expect(cover.webpSrcSet).toContain(`${image}@672w.webp 672w`);
    expect(cover.fallbackSrcSet).toContain(`${image}@672w 672w`);
    expect(cover.fallbackSrc).toBe(`${image}@672w`);
    expect(cover.originalSrc).toBe(image);
    expect(cover.sizes).toBe(COVER_IMAGE_PRESETS.card.sizes);
    expect(cover.avifSrcSet).not.toContain("1c");
    const avatar = buildBilibiliImageSourceSet(image, AVATAR_IMAGE_PRESETS.sm)!;
    expect(avatar.avifSrcSet).toContain(`${image}@96w_96h_1c_1s.avif 96w`);
    expect(avatar.webpSrcSet).toContain(`${image}@96w_96h_1c_1s.webp 96w`);
    expect(avatar.fallbackSrcSet).toContain(`${image}@96w_96h_1c_1s 96w`);
    expect(avatar.fallbackSrc).toBe(`${image}@96w_96h_1c_1s`);
    expect(avatar.originalSrc).toBe(image);
    expect(avatar.sizes).toBe("32px");
  });
});
