import { useId } from "react";
import { ImageOff } from "lucide-react";
import { cn } from "../lib/utils";

export interface TitleCoverArtworkProps {
  title: string;
  orientation?: "landscape" | "portrait";
  eyebrow?: string | null;
  imageFailed?: boolean;
  className?: string;
}

type PatternVariant = 0 | 1 | 2 | 3;

function hashTitleFnv1a(input: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

const LETTER_OR_DIGIT_RE = /[\p{L}\p{N}]/u;

export function extractTitleMonogram(title: string): string {
  const trimmed = title.trim();
  if (!trimmed) return "";
  for (const char of trimmed) {
    if (LETTER_OR_DIGIT_RE.test(char)) {
      return /^[a-z]$/.test(char) ? char.toUpperCase() : char;
    }
  }
  const first = Array.from(trimmed)[0] ?? "";
  return /^[a-z]$/.test(first) ? first.toUpperCase() : first;
}

export function resolveTitlePatternVariant(title: string): PatternVariant {
  return (hashTitleFnv1a(title.trim()) % 4) as PatternVariant;
}

function PatternBackdrop({
  variant,
  patternId,
}: {
  variant: PatternVariant;
  patternId: string;
}) {
  if (variant === 0) {
    // 0: 正交细网格
    return (
      <svg
        aria-hidden="true"
        className="ui-title-cover-pattern pointer-events-none absolute inset-0 size-full"
      >
        <defs>
          <pattern
            id={patternId}
            width="24"
            height="24"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M 24 0 L 0 0 0 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="0.75"
            />
            <path
              d="M 0 0 L 3 0 M 0 0 L 0 3"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.15"
            />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill={`url(#${patternId})`} />
      </svg>
    );
  }

  if (variant === 1) {
    // 1: 斜向细线
    return (
      <svg
        aria-hidden="true"
        className="ui-title-cover-pattern pointer-events-none absolute inset-0 size-full"
      >
        <defs>
          <pattern
            id={patternId}
            width="16"
            height="16"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M -4 4 L 4 -4 M 0 16 L 16 0 M 12 20 L 20 12"
              fill="none"
              stroke="currentColor"
              strokeWidth="0.75"
            />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill={`url(#${patternId})`} />
      </svg>
    );
  }

  if (variant === 2) {
    // 2: 几何角弧
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 320 320"
        preserveAspectRatio="xMaxYMax slice"
        className="ui-title-cover-pattern pointer-events-none absolute inset-0 size-full"
      >
        <circle
          cx="300"
          cy="300"
          r="76"
          fill="none"
          stroke="currentColor"
          strokeWidth="0.9"
        />
        <circle
          cx="300"
          cy="300"
          r="132"
          fill="none"
          stroke="currentColor"
          strokeWidth="0.9"
        />
        <circle
          cx="300"
          cy="300"
          r="188"
          fill="none"
          stroke="currentColor"
          strokeWidth="0.9"
        />
        <circle
          cx="300"
          cy="300"
          r="244"
          fill="none"
          stroke="currentColor"
          strokeWidth="0.9"
        />
        <line
          x1="300"
          y1="300"
          x2="112"
          y2="112"
          stroke="currentColor"
          strokeWidth="0.75"
        />
        <line
          x1="44"
          y1="300"
          x2="320"
          y2="300"
          stroke="currentColor"
          strokeWidth="0.75"
        />
      </svg>
    );
  }

  // 3: 精密标尺刻度
  const topPatternId = `${patternId}-top`;
  const bottomPatternId = `${patternId}-bottom`;
  return (
    <div
      aria-hidden="true"
      className="ui-title-cover-pattern pointer-events-none absolute inset-0 size-full"
    >
      <svg className="absolute inset-x-0 top-0 h-3 w-full">
        <defs>
          <pattern
            id={topPatternId}
            width="32"
            height="12"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M 0 0 L 0 8 M 8 0 L 8 4 M 16 0 L 16 6 M 24 0 L 24 4"
              fill="none"
              stroke="currentColor"
              strokeWidth="0.85"
            />
          </pattern>
        </defs>
        <rect width="100%" height="12" fill={`url(#${topPatternId})`} />
      </svg>
      <svg className="absolute inset-x-0 bottom-0 h-3 w-full">
        <defs>
          <pattern
            id={bottomPatternId}
            width="32"
            height="12"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M 0 12 L 0 4 M 8 12 L 8 8 M 16 12 L 16 6 M 24 12 L 24 8"
              fill="none"
              stroke="currentColor"
              strokeWidth="0.85"
            />
          </pattern>
        </defs>
        <rect width="100%" height="12" fill={`url(#${bottomPatternId})`} />
      </svg>
      <div className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-current opacity-40" />
    </div>
  );
}

export function TitleCoverArtwork({
  title,
  orientation = "landscape",
  eyebrow,
  imageFailed = false,
  className,
}: TitleCoverArtworkProps) {
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const normalizedTitle = title.trim();
  const normalizedEyebrow = eyebrow?.trim() || null;
  const monogram = extractTitleMonogram(normalizedTitle);
  const patternVariant = resolveTitlePatternVariant(normalizedTitle);
  const patternId = `title-cover-pat-${patternVariant}-${reactId || "id"}`;

  return (
    <div
      aria-hidden="true"
      data-slot="title-cover-artwork"
      data-orientation={orientation}
      data-pattern={patternVariant}
      className={cn(
        "ui-title-cover bg-gradient-to-br from-surface via-surface-muted/80 to-surface-elevated",
        className,
      )}
    >
      <PatternBackdrop variant={patternVariant} patternId={patternId} />

      {/* 极细装帧内衬光边，提升纸面书封质感 */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 ring-1 ring-inset ring-line/50"
      />

      {/* 超小缩略图（< 84px）：收敛为居中的精致首字方块徽记 */}
      <div className="ui-title-cover-micro relative z-10 h-full w-full items-center justify-center p-1">
        {orientation === "portrait" ? (
          <span className="pointer-events-none absolute inset-1 rounded-[calc(var(--radius-control)-3px)] border border-line/80" />
        ) : null}
        {imageFailed ? (
          <ImageOff
            className="pointer-events-none absolute top-1 right-1 size-2.5 text-ink-muted opacity-70"
            strokeWidth={1.75}
            aria-hidden="true"
          />
        ) : null}
        <span className="ui-title-cover-micro-tile inline-flex items-center justify-center rounded-[calc(var(--radius-control)-2px)] border border-line-strong bg-surface/90 font-semibold leading-none text-ink shadow-card">
          {monogram}
        </span>
      </div>

      {/* 常规与中等尺寸（>= 84px）：16:9 刊头卡片 vs 2:3 精装海报双版式 */}
      {orientation === "portrait" ? (
        <div className="ui-title-cover-editorial ui-title-cover-portrait relative z-10 h-full w-full flex-col items-center justify-between text-center">
          <span className="ui-title-cover-portrait-frame pointer-events-none absolute rounded-[calc(var(--radius-control)-2px)] border border-line-strong/80" />

          <div className="relative z-10 flex max-w-full flex-col items-center gap-1.5 min-w-0">
            {normalizedEyebrow || imageFailed ? (
              <span className="ui-title-cover-eyebrow !mb-0 flex max-w-full items-center justify-center gap-1 font-mono font-medium uppercase tracking-[0.1em] text-ink-muted">
                {imageFailed ? (
                  <ImageOff
                    className="size-2.5 shrink-0 opacity-75"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                ) : null}
                {normalizedEyebrow ? (
                  <span className="truncate">{normalizedEyebrow}</span>
                ) : null}
              </span>
            ) : null}
            <span className="ui-title-cover-portrait-rule relative h-px bg-line-strong/80">
              <span className="absolute inset-y-0 left-1/2 w-2.5 -translate-x-1/2 bg-accent/65" />
            </span>
          </div>

          <div className="relative z-10 flex min-h-0 w-full flex-1 items-center justify-center py-1">
            <span className="ui-title-cover-portrait-title line-clamp-3 text-center font-semibold tracking-[-0.015em] text-ink break-words">
              {normalizedTitle}
            </span>
          </div>

          {monogram ? (
            <div className="relative z-10 flex items-center justify-center gap-2">
              <span className="ui-title-cover-portrait-wing h-px w-3 bg-line-strong/80" />
              <span className="ui-title-cover-portrait-seal inline-flex items-center justify-center rounded-[calc(var(--radius-control)-3px)] border border-line-strong/85 bg-surface/92 font-mono font-semibold leading-none text-ink-secondary shadow-card">
                {monogram}
              </span>
              <span className="ui-title-cover-portrait-wing h-px w-3 bg-line-strong/80" />
            </div>
          ) : (
            <span className="h-px w-4 bg-line" />
          )}
        </div>
      ) : (
        <div className="ui-title-cover-editorial ui-title-cover-landscape relative z-10 h-full w-full items-center justify-start text-left">
          {/* 精装档案内框线 */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-2 rounded-[calc(var(--radius-control)-3px)] border border-line/65"
          />

          {monogram ? (
            <span className="ui-title-cover-watermark pointer-events-none absolute top-1/2 -translate-y-1/2 font-semibold leading-none select-none">
              {monogram}
            </span>
          ) : null}

          <div className="ui-title-cover-landscape-body relative z-10 flex min-w-0 items-stretch">
            <span className="flex w-[3px] shrink-0 flex-col overflow-hidden rounded-full bg-line-strong/75">
              <span className="h-3.5 w-full shrink-0 bg-accent/85" />
            </span>

            <div className="flex min-w-0 flex-1 flex-col justify-center">
              {normalizedEyebrow || imageFailed ? (
                <span className="ui-title-cover-eyebrow flex min-w-0 items-center gap-1 font-mono font-medium uppercase tracking-[0.08em] text-ink-muted">
                  {imageFailed ? (
                    <ImageOff
                      className="size-2.5 shrink-0 opacity-75"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  ) : null}
                  {normalizedEyebrow ? (
                    <span className="truncate">{normalizedEyebrow}</span>
                  ) : null}
                </span>
              ) : null}
              <span className="ui-title-cover-landscape-title line-clamp-2 font-semibold tracking-[-0.015em] text-ink break-words">
                {normalizedTitle}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
