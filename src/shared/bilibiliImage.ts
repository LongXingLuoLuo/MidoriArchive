export type BilibiliImageFormat = "avif" | "webp" | "jpeg" | "png";
export type CoverMediaSizePreset = "thumb" | "card" | "detail";
export type AvatarSizePreset = "xs" | "sm" | "md" | "lg";

export const COVER_IMAGE_PRESETS = {
  thumb: { widths: [160, 320, 480], fallbackWidth: 320, sizes: "(min-width: 640px) 128px, 96px" },
  card: { widths: [320, 480, 672, 960], fallbackWidth: 672, sizes: "(min-width: 1024px) 320px, (min-width: 640px) 50vw, 100vw" },
  detail: { widths: [480, 672, 960, 1280], fallbackWidth: 960, sizes: "(min-width: 1024px) 340px, (min-width: 768px) 300px, 100vw" },
} as const;

export const AVATAR_IMAGE_PRESETS = {
  xs: { widths: [48, 96], fallbackWidth: 96, sizes: "20px", aspectRatio: "square" },
  sm: { widths: [64, 96, 128], fallbackWidth: 96, sizes: "32px", aspectRatio: "square" },
  md: { widths: [96, 128, 192], fallbackWidth: 128, sizes: "44px", aspectRatio: "square" },
  lg: { widths: [128, 192], fallbackWidth: 128, sizes: "56px", aspectRatio: "square" },
} as const;

function parseImage(input: string): URL | null {
  try {
    const url = new URL(input.trim());
    if (!/^https?:$/.test(url.protocol) || !/(^|\.)(hdslb\.com|biliimg\.com)$/i.test(url.hostname) || !url.pathname.startsWith("/bfs/") || url.search) return null;
    const pathname = url.pathname.replace(/@[^/]*$/, "");
    if (!/\.(jpg|jpeg|png|webp|avif)$/i.test(pathname)) return null;
    url.pathname = pathname;
    url.protocol = "https:";
    return url;
  } catch {
    return null;
  }
}

export function isBilibiliBfsImageUrl(url: string): boolean {
  return parseImage(url) !== null;
}

export function stripBilibiliImageParams(url: string): string {
  return parseImage(url)?.toString() ?? url.trim();
}

export function buildBilibiliImageUrl(url: string, options: { width?: number; height?: number; crop?: boolean; shortEdge?: boolean; quality?: number; format?: BilibiliImageFormat }): string {
  const parsed = parseImage(url);
  if (!parsed) return url;
  const parts: string[] = [];
  const dimension = (value: number | undefined) => value !== undefined && Number.isFinite(value) && Math.round(value) > 0 ? Math.round(value) : undefined;
  const width = dimension(options.width);
  const height = dimension(options.height);
  if (width) parts.push(`${width}w`);
  if (height) parts.push(`${height}h`);
  if (options.crop && (width || height)) parts.push("1c");
  if (options.shortEdge) parts.push("1s");
  const quality = dimension(options.quality);
  if (quality && options.quality! >= 1 && options.quality! <= 100) parts.push(`${quality}q`);
  if (parts.length || options.format) parsed.pathname += `@${parts.join("_")}${options.format ? `.${options.format}` : ""}`;
  return parsed.toString();
}

export function buildBilibiliImageSourceSet(url: string, options: { widths: readonly number[]; aspectRatio?: "square"; sizes: string; fallbackWidth?: number; quality?: number }): { avifSrcSet: string; webpSrcSet: string; fallbackSrc: string; fallbackSrcSet: string; originalSrc: string; sizes: string } | null {
  if (!isBilibiliBfsImageUrl(url)) return null;
  const widths = [...new Set(options.widths.filter((w) => Number.isFinite(w) && Math.round(w) > 0).map(Math.round))];
  if (!widths.length) return null;
  const makeUrl = (width: number, format?: BilibiliImageFormat) => buildBilibiliImageUrl(url, {
    width, ...(options.aspectRatio === "square" ? { height: width, crop: true, shortEdge: true } : {}), quality: options.quality, format,
  });
  const set = (format?: BilibiliImageFormat) => widths.map((w) => `${makeUrl(w, format)} ${w}w`).join(", ");
  return { avifSrcSet: set("avif"), webpSrcSet: set("webp"), fallbackSrcSet: set(), fallbackSrc: makeUrl(options.fallbackWidth ?? widths[Math.floor(widths.length / 2)]!), originalSrc: stripBilibiliImageParams(url), sizes: options.sizes };
}
