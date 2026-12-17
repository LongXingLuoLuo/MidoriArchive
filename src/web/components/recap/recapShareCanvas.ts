import { resolveArtworkDisplayUrl } from "@/shared/mediaProxy";
import type { RecapWorkItem } from "@/shared/types";
import type { RecapShareContext, RecapShareTheme } from "./recapShareUtils";
import { formatCompactHours, formatPct } from "./recapUtils";

export interface RenderRecapPosterOptions {
  ctx: RecapShareContext;
  theme: RecapShareTheme;
  /** 1.5 produces a 1080 × 1920 Full HD 9:16 PNG (default). */
  scale?: number;
}

export interface RenderedRecapPoster {
  blob: Blob;
  dataUrl: string;
  width: number;
  height: number;
}

const WIDTH = 720;
const HEIGHT = 1280;
const DAY_MS = 86_400_000;
const IMAGE_LOAD_TIMEOUT_MS = 4500;
const SANS = '"Inter", "SF Pro Text", "PingFang SC", "Hiragino Sans GB", "Noto Sans SC", "Microsoft YaHei", "Segoe UI", sans-serif';
const MONO = '"JetBrains Mono", "Cascadia Code", Menlo, Consolas, monospace';

interface PosterPalette {
  canvas: string;
  surface: string;
  mutedSurface: string;
  ink: string;
  secondary: string;
  border: string;
  accent: string;
  accentBorder: string;
  accentSoft: string;
}

function readPosterPalette(theme: RecapShareTheme): PosterPalette {
  const probe = document.createElement("div");
  probe.dataset.theme = theme;
  probe.hidden = true;
  document.body.append(probe);

  try {
    const computed = getComputedStyle(probe);
    const normalizeColor = (raw: string) => {
      probe.style.color = "";
      probe.style.color = raw;
      return getComputedStyle(probe).color || raw;
    };
    const read = (token: string) => {
      const value = computed.getPropertyValue(token).trim();
      if (!value) throw new Error(`海报配色缺少 CSS Token ${token}`);
      return normalizeColor(value);
    };

    return {
      canvas: read("--bg-canvas"),
      surface: read("--bg-surface"),
      mutedSurface: read("--bg-surface-muted"),
      ink: read("--text-primary"),
      secondary: read("--text-secondary"),
      border: read("--border-subtle"),
      accent: read("--accent-primary"),
      accentBorder: read("--border-accent"),
      accentSoft: read("--accent-soft"),
    };
  } finally {
    probe.remove();
  }
}

function toSafeCanvasArtworkUrl(rawUrl: string | null | undefined): string | null {
  const resolved = resolveArtworkDisplayUrl(rawUrl);
  if (!resolved) return null;
  if (resolved.startsWith("/")) return resolved;
  if (typeof window !== "undefined") {
    try {
      const parsed = new URL(resolved, window.location.origin);
      if (parsed.origin === window.location.origin) {
        return parsed.href;
      }
    } catch {
      return null;
    }
  }
  return null;
}

function withAlpha(cssColor: string, alpha: number): string {
  const match = cssColor.match(/rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)/i);
  if (match) {
    return `rgba(${match[1]}, ${match[2]}, ${match[3]}, ${alpha})`;
  }
  return cssColor;
}

function loadCanvasImage(url: string): Promise<HTMLImageElement | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), IMAGE_LOAD_TIMEOUT_MS);

  return fetch(url, { signal: controller.signal })
    .then((res) => (res.ok ? res.blob() : null))
    .then(
      (blob) =>
        new Promise<HTMLImageElement | null>((resolve) => {
          if (!blob) {
            resolve(null);
            return;
          }
          const objectUrl = URL.createObjectURL(blob);
          const img = new Image();
          img.decoding = "async";
          img.onload = () => {
            URL.revokeObjectURL(objectUrl);
            resolve(img.naturalWidth > 0 && img.naturalHeight > 0 ? img : null);
          };
          img.onerror = () => {
            URL.revokeObjectURL(objectUrl);
            resolve(null);
          };
          img.src = objectUrl;
        }),
    )
    .catch(() => null)
    .finally(() => {
      window.clearTimeout(timer);
    });
}

function roundedPath(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  g.beginPath();
  g.moveTo(x + radius, y);
  g.arcTo(x + w, y, x + w, y + h, radius);
  g.arcTo(x + w, y + h, x, y + h, radius);
  g.arcTo(x, y + h, x, y, radius);
  g.arcTo(x, y, x + w, y, radius);
  g.closePath();
}

function drawCoverImage(
  g: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
) {
  const imgRatio = img.naturalWidth / img.naturalHeight;
  const boxRatio = w / h;
  let sx = 0;
  let sy = 0;
  let sw = img.naturalWidth;
  let sh = img.naturalHeight;

  if (imgRatio > boxRatio) {
    sw = img.naturalHeight * boxRatio;
    sx = (img.naturalWidth - sw) / 2;
  } else {
    sh = img.naturalWidth / boxRatio;
    sy = (img.naturalHeight - sh) / 2;
  }

  g.save();
  roundedPath(g, x, y, w, h, radius);
  g.clip();
  g.drawImage(img, sx, sy, sw, sh, x, y, w, h);
  g.restore();
}

function drawAutoSizedCenteredText(
  g: CanvasRenderingContext2D,
  value: string,
  centerX: number,
  y: number,
  maxWidth: number,
  baseSize: number,
  minSize: number,
  weight: number,
  family: string,
  color: string,
) {
  let size = baseSize;
  g.font = `${weight} ${size}px ${family}`;
  while (size > minSize && g.measureText(value).width > maxWidth) {
    size -= 2;
    g.font = `${weight} ${size}px ${family}`;
  }
  g.fillStyle = color;
  g.textAlign = "center";
  g.fillText(value, centerX, y, maxWidth);
}

function pickWorkArtworkUrl(work: RecapWorkItem): string | null {
  return toSafeCanvasArtworkUrl(work.posterUrl) ?? toSafeCanvasArtworkUrl(work.coverUrl);
}

function collectFeaturedWorks(ctx: RecapShareContext): RecapWorkItem[] {
  const seen = new Set<string>();
  const merged: RecapWorkItem[] = [];
  for (const item of [...ctx.data.topGames, ...ctx.data.watchWorks]) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    merged.push(item);
  }
  merged.sort((a, b) => {
    if (b.streamCount !== a.streamCount) {
      return b.streamCount - a.streamCount;
    }
    return b.estimatedDurationSec - a.estimatedDurationSec;
  });
  return merged;
}

function collectBackgroundUrls(ctx: RecapShareContext, featured: RecapWorkItem[]): string[] {
  const urls: string[] = [];
  const seen = new Set<string>();
  const push = (raw: string | null | undefined) => {
    const safe = toSafeCanvasArtworkUrl(raw);
    if (!safe || seen.has(safe)) return;
    seen.add(safe);
    urls.push(safe);
  };

  for (const item of featured) {
    push(item.posterUrl);
    push(item.coverUrl);
  }
  for (const item of ctx.data.featuredWorksLegend) push(item.coverUrl);
  return urls.slice(0, 24);
}

function formatLongestStreamCompact(durationSec: number): string {
  const totalMinutes = Math.max(1, Math.round(durationSec / 60));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}m`;
  if (minutes === 0) return `${hours}h`;
  return `${hours}h ${minutes}m`;
}

function buildPosterMetrics(
  ctx: RecapShareContext,
  daysInYear: number,
): Array<{ value: string; label: string }> {
  const { overview } = ctx.data;
  const intFmt = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 0 });
  const activePct = formatPct((overview.activeDays / daysInYear) * 100);
  const longestStreamText = overview.records.longestStream
    ? formatLongestStreamCompact(overview.records.longestStream.durationSec)
    : null;
  const longestStreakText =
    overview.records.longestStreak && overview.records.longestStreak.days > 1
      ? `${overview.records.longestStreak.days} 天`
      : null;

  const third =
    overview.uniqueGamesCount > 0
      ? { value: intFmt.format(overview.uniqueGamesCount), label: "玩过的游戏" }
      : longestStreakText
        ? { value: longestStreakText, label: "最长连播纪录" }
        : {
            value: intFmt.format(overview.uniqueGamesCount + overview.uniqueWatchCount),
            label: "涉猎作品数",
          };

  const fourth = longestStreamText
    ? { value: longestStreamText, label: "最长单场" }
    : overview.uniqueWatchCount > 0
      ? { value: intFmt.format(overview.uniqueWatchCount), label: "一起看的影视" }
      : longestStreakText && third.label !== "最长连播纪录"
        ? { value: longestStreakText, label: "最长连播纪录" }
        : {
            value: formatCompactHours(overview.avgDurationSec),
            label: "场均直播时长",
          };

  return [
    { value: intFmt.format(overview.totalStreams), label: "全年开播场次" },
    { value: intFmt.format(overview.activeDays), label: `开播天数 · ${activePct}` },
    third,
    fourth,
  ];
}

function drawTiltedArtworkWall(
  g: CanvasRenderingContext2D,
  images: HTMLImageElement[],
  p: PosterPalette,
  theme: RecapShareTheme,
) {
  g.fillStyle = p.canvas;
  g.fillRect(0, 0, WIDTH, HEIGHT);

  if (images.length > 0) {
    g.save();
    g.translate(WIDTH / 2, HEIGHT / 2);
    g.rotate((-14 * Math.PI) / 180);

    const cols = 5;
    const rows = 6;
    const cardW = 196;
    const cardH = 266;
    const gap = 14;
    const totalW = cols * cardW + (cols - 1) * gap;
    const totalH = rows * cardH + (rows - 1) * gap;
    const startX = -totalW / 2;
    const startY = -totalH / 2;

    g.globalAlpha = theme === "dark" ? 0.36 : 0.24;
    let idx = 0;
    for (let row = 0; row < rows; row += 1) {
      const staggerX = (row % 2) * 34;
      for (let col = 0; col < cols; col += 1) {
        const img = images[idx % images.length]!;
        const x = startX + col * (cardW + gap) + staggerX;
        const y = startY + row * (cardH + gap);
        drawCoverImage(g, img, x, y, cardW, cardH, 10);
        idx += 1;
      }
    }
    g.restore();
  }

  // 同色系半透明渐变蒙版（严禁渐变到 transparent 以免亮色发灰）
  const vGrad = g.createLinearGradient(0, 0, 0, HEIGHT);
  if (theme === "dark") {
    vGrad.addColorStop(0, withAlpha(p.canvas, 0.86));
    vGrad.addColorStop(0.28, withAlpha(p.canvas, 0.56));
    vGrad.addColorStop(0.65, withAlpha(p.canvas, 0.62));
    vGrad.addColorStop(1, withAlpha(p.canvas, 0.92));
  } else {
    vGrad.addColorStop(0, withAlpha(p.canvas, 0.9));
    vGrad.addColorStop(0.3, withAlpha(p.canvas, 0.68));
    vGrad.addColorStop(0.68, withAlpha(p.canvas, 0.72));
    vGrad.addColorStop(1, withAlpha(p.canvas, 0.94));
  }

  g.save();
  g.fillStyle = vGrad;
  g.fillRect(0, 0, WIDTH, HEIGHT);

  // 极克制的顶部奶绿品牌光晕（同色系渐变到 alpha 0，干净无脏灰）
  const radial = g.createRadialGradient(WIDTH / 2, 160, 20, WIDTH / 2, 160, 440);
  radial.addColorStop(0, withAlpha(p.accent, theme === "dark" ? 0.18 : 0.1));
  radial.addColorStop(1, withAlpha(p.accent, 0));
  g.fillStyle = radial;
  g.fillRect(0, 0, WIDTH, 640);
  g.restore();
}

function drawPoster(
  g: CanvasRenderingContext2D,
  ctx: RecapShareContext,
  theme: RecapShareTheme,
  imageMap: Map<string, HTMLImageElement>,
  featuredWorks: RecapWorkItem[],
  backgroundUrls: string[],
) {
  const { data, siteName, streamerName, shareUrl } = ctx;
  const { year, overview } = data;
  const p = readPosterPalette(theme);
  const start = Date.UTC(year, 0, 1);
  const daysInYear = (Date.UTC(year + 1, 0, 1) - start) / DAY_MS;

  const bgImages = backgroundUrls
    .map((u) => imageMap.get(u))
    .filter((img): img is HTMLImageElement => Boolean(img));

  drawTiltedArtworkWall(g, bgImages, p, theme);

  g.textBaseline = "alphabetic";
  const centerX = WIDTH / 2;

  // 1. 顶部品牌眉标 + 主标题
  g.save();
  g.globalAlpha = 0.8;
  drawAutoSizedCenteredText(
    g,
    `${siteName.toUpperCase()}  ·  ANNUAL ARCHIVE`,
    centerX,
    72,
    WIDTH - 96,
    14,
    12,
    600,
    MONO,
    p.secondary,
  );
  g.restore();

  drawAutoSizedCenteredText(
    g,
    `${streamerName} 的`,
    centerX,
    136,
    WIDTH - 96,
    28,
    20,
    700,
    SANS,
    p.accent,
  );

  drawAutoSizedCenteredText(
    g,
    `${year} 年度回顾`,
    centerX,
    208,
    WIDTH - 80,
    60,
    40,
    800,
    SANS,
    p.ink,
  );

  // 2. 中央 Hero 大数字（全年累计小时）
  const totalHours = overview.totalDurationSec / 3600;
  const heroValue = (
    totalHours >= 100
      ? new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 0 })
      : new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 1 })
  ).format(totalHours);

  g.save();
  if (theme === "dark") {
    g.shadowColor = p.canvas;
    g.shadowBlur = 24;
  }
  drawAutoSizedCenteredText(
    g,
    heroValue,
    centerX,
    364,
    WIDTH - 80,
    118,
    76,
    800,
    SANS,
    p.ink,
  );
  g.restore();

  drawAutoSizedCenteredText(
    g,
    "全年累计直播小时",
    centerX,
    408,
    WIDTH - 96,
    22,
    18,
    600,
    SANS,
    p.ink,
  );

  // 3. 2×2 半透明毛玻璃核心数据块
  const metrics = buildPosterMetrics(ctx, daysInYear);
  const gridLeft = 48;
  const gridGap = 16;
  const cellW = (WIDTH - gridLeft * 2 - gridGap) / 2;
  const cellH = 168;
  const gridTop = 466;

  metrics.forEach((metric, index) => {
    const col = index % 2;
    const row = Math.floor(index / 2);
    const x = gridLeft + col * (cellW + gridGap);
    const y = gridTop + row * (cellH + gridGap);

    g.save();
    roundedPath(g, x, y, cellW, cellH, 14);
    g.globalAlpha = theme === "dark" ? 0.68 : 0.84;
    g.fillStyle = p.surface;
    g.fill();
    g.globalAlpha = theme === "dark" ? 0.55 : 0.85;
    g.strokeStyle = p.border;
    g.lineWidth = 1.25;
    g.stroke();
    g.restore();

    drawAutoSizedCenteredText(
      g,
      metric.value,
      x + cellW / 2,
      y + 92,
      cellW - 32,
      58,
      30,
      800,
      SANS,
      p.ink,
    );
    drawAutoSizedCenteredText(
      g,
      metric.label,
      x + cellW / 2,
      y + 134,
      cellW - 28,
      18,
      14,
      500,
      SANS,
      p.secondary,
    );
  });

  // 4. 底部压轴：5 张竖版作品海报一字排开（纯海报不显示标题）
  const topWorks = featuredWorks.slice(0, 5);
  const worksHeaderY = 892;

  if (topWorks.length > 0) {
    const allGames = topWorks.every((w) => w.category === "game");
    drawAutoSizedCenteredText(
      g,
      allGames ? "年度最热玩的游戏" : "年度最热作品",
      centerX,
      worksHeaderY,
      WIDTH - 96,
      21,
      17,
      700,
      SANS,
      p.ink,
    );
    drawAutoSizedCenteredText(
      g,
      "按直播场次排序",
      centerX,
      worksHeaderY + 26,
      WIDTH - 96,
      14,
      12,
      500,
      SANS,
      p.secondary,
    );

    const count = topWorks.length;
    const posterGap = 10;
    const maxRowWidth = WIDTH - 64;
    const posterW = Math.min(136, Math.floor((maxRowWidth - (count - 1) * posterGap) / count));
    const posterH = Math.round(posterW * 1.5);
    const rowW = count * posterW + (count - 1) * posterGap;
    const rowStartX = Math.round((WIDTH - rowW) / 2);
    const posterY = worksHeaderY + 54;

    topWorks.forEach((work, index) => {
      const x = rowStartX + index * (posterW + posterGap);
      const safeUrl = pickWorkArtworkUrl(work);
      const img = safeUrl ? imageMap.get(safeUrl) ?? null : null;

      // 柔和底影
      g.save();
      g.shadowColor = withAlpha(p.ink, theme === "dark" ? 0.45 : 0.16);
      g.shadowBlur = 14;
      g.shadowOffsetY = 6;
      roundedPath(g, x, posterY, posterW, posterH, 8);
      g.fillStyle = p.mutedSurface;
      g.fill();
      g.restore();

      if (img) {
        drawCoverImage(g, img, x, posterY, posterW, posterH, 8);
      } else {
        // 无同源封面时的极简排版降级卡
        g.save();
        roundedPath(g, x, posterY, posterW, posterH, 8);
        g.fillStyle = p.surface;
        g.fill();
        g.strokeStyle = p.border;
        g.lineWidth = 1;
        g.stroke();
        const glyph = Array.from(work.title.trim())[0] ?? String(index + 1);
        drawAutoSizedCenteredText(
          g,
          glyph,
          x + posterW / 2,
          posterY + posterH * 0.54,
          posterW - 24,
          44,
          28,
          700,
          SANS,
          p.accent,
        );
        g.restore();
      }

      // 轻微边框收口
      g.save();
      roundedPath(g, x, posterY, posterW, posterH, 8);
      g.globalAlpha = 0.4;
      g.strokeStyle = p.border;
      g.lineWidth = 1;
      g.stroke();
      g.restore();

      // 底部居中直播场次小标牌
      const badgeLabel = `${work.streamCount} 场`;

      const badgeW = Math.max(54, Math.min(posterW - 18, 72));
      const badgeH = 26;
      const badgeX = x + (posterW - badgeW) / 2;
      const badgeY = posterY + posterH - badgeH + 6;

      g.save();
      g.shadowColor = p.canvas;
      g.shadowBlur = 8;
      roundedPath(g, badgeX, badgeY, badgeW, badgeH, 5);
      g.fillStyle = theme === "dark" ? p.ink : p.surface;
      g.fill();
      g.strokeStyle = p.border;
      g.lineWidth = 1;
      g.stroke();
      g.restore();

      drawAutoSizedCenteredText(
        g,
        badgeLabel,
        badgeX + badgeW / 2,
        badgeY + 18,
        badgeW - 10,
        14,
        11,
        700,
        MONO,
        theme === "dark" ? p.canvas : p.ink,
      );
    });
  }

  // 5. 最底部极简落款
  const shortUrl = shareUrl.replace(/^https?:\/\//i, "");
  g.save();
  g.globalAlpha = 0.72;
  drawAutoSizedCenteredText(
    g,
    `${siteName}  ·  ${shortUrl}`,
    centerX,
    HEIGHT - 44,
    WIDTH - 96,
    13,
    11,
    500,
    MONO,
    p.secondary,
  );
  g.restore();
}

export async function renderRecapPoster({
  ctx,
  theme,
  scale = 1.5,
}: RenderRecapPosterOptions): Promise<RenderedRecapPoster> {
  // Round in 9 × 16 units to keep exact 9:16 output ratio.
  const unit = Math.round(80 * scale);
  const width = unit * 9;
  const height = unit * 16;
  if (!Number.isFinite(unit) || unit < 1 || height > 4096) {
    throw new RangeError("海报尺寸超出 Canvas 支持范围");
  }

  try {
    await document.fonts?.ready;
  } catch {
    // Continue with the system font stack.
  }

  const featuredWorks = collectFeaturedWorks(ctx);
  const backgroundUrls = collectBackgroundUrls(ctx, featuredWorks);
  const urlsToLoad = new Set<string>(backgroundUrls);
  for (const work of featuredWorks.slice(0, 5)) {
    const safeUrl = pickWorkArtworkUrl(work);
    if (safeUrl) urlsToLoad.add(safeUrl);
  }

  const loadedEntries = await Promise.all(
    Array.from(urlsToLoad).map(async (url) => [url, await loadCanvasImage(url)] as const),
  );
  const imageMap = new Map<string, HTMLImageElement>();
  for (const [url, img] of loadedEntries) {
    if (img) imageMap.set(url, img);
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  let blob: Blob;
  try {
    const g = canvas.getContext("2d");
    if (!g) throw new Error("无法初始化海报画布");
    g.scale(width / WIDTH, height / HEIGHT);
    drawPoster(g, ctx, theme, imageMap, featuredWorks, backgroundUrls);
    blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((result) => {
        if (result) resolve(result);
        else reject(new Error("无法导出 PNG 海报"));
      }, "image/png");
    });
  } finally {
    canvas.width = canvas.height = 0;
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("无法读取 PNG 海报"));
    reader.readAsDataURL(blob);
  });
  return { blob, dataUrl, width, height };
}

export function downloadPosterBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  try {
    document.body.append(link);
    link.click();
  } finally {
    link.remove();
    // Keep the URL alive while Safari starts the download.
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
}
