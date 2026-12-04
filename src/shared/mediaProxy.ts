export const MEDIA_PROXY_ALLOWED_HOSTS = ["image.tmdb.org", "lain.bgm.tv", "shared.fastly.steamstatic.com", "s4.anilist.co", "images.igdb.com", "cdn2.steamgriddb.com", "cdn.steamgriddb.com", "t.vndb.org"] as const;

export function isProxyableArtworkUrl(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);
    return url.protocol === "https:" && !url.username && !url.password &&
      (!url.port || url.port === "443") &&
      (MEDIA_PROXY_ALLOWED_HOSTS as readonly string[]).includes(url.hostname.toLowerCase());
  } catch { return false; }
}

export function resolveArtworkDisplayUrl(url: string | null | undefined): string | null {
  const trimmed = url?.trim();
  if (!trimmed) return null;
  return isProxyableArtworkUrl(trimmed) ? `/api/media/proxy?url=${encodeURIComponent(trimmed)}` : trimmed;
}
