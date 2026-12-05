import type { ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import { Link } from "react-router";
import {
  parseAboutRichText,
  type AboutMentionDirectoryEntry,
  type AboutRichTextInlineToken,
} from "@/shared/aboutRichText";
import { cn } from "@/web/lib/utils";

export interface AboutRichTextProps {
  text: string;
  directory?: readonly AboutMentionDirectoryEntry[];
  className?: string;
  paragraphClassName?: string;
}

function renderToken(token: AboutRichTextInlineToken, key: string): ReactNode {
  switch (token.type) {
    case "text":
      return token.text;

    case "strong":
      return (
        <strong key={key} className="font-semibold text-ink">
          {token.text}
        </strong>
      );

    case "link":
      if (token.external) {
        return (
          <a
            key={key}
            href={token.href}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-baseline gap-0.5 text-ink underline decoration-line-strong underline-offset-4 hover:text-accent hover:decoration-accent transition-colors duration-150 ui-focus-ring rounded-xs"
          >
            <span>{token.label}</span>
            <ArrowUpRight
              className="size-3 self-center shrink-0 text-ink-muted"
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </a>
        );
      }
      return (
        <Link
          key={key}
          to={token.href}
          className="text-ink underline decoration-line-strong underline-offset-4 hover:text-accent hover:decoration-accent transition-colors duration-150 ui-focus-ring rounded-xs"
        >
          {token.label}
        </Link>
      );

    case "mention": {
      const title = token.uid ? `${token.name}（UID ${token.uid}）` : token.name;
      const chipClass =
        "inline-flex items-center gap-0.5 align-baseline rounded-control border border-line bg-surface-muted/80 px-1.5 py-0.5 mx-0.5 text-xs font-medium leading-tight text-ink hover:border-line-strong hover:bg-surface-elevated hover:text-accent transition-colors duration-150 ui-focus-ring";

      if (token.href.startsWith("/")) {
        return (
          <Link key={key} to={token.href} title={title} className={chipClass}>
            <span className="text-ink-muted" aria-hidden="true">
              @
            </span>
            <span>{token.name}</span>
          </Link>
        );
      }

      return (
        <a
          key={key}
          href={token.href}
          target="_blank"
          rel="noopener noreferrer"
          title={title}
          className={chipClass}
        >
          <span className="text-ink-muted" aria-hidden="true">
            @
          </span>
          <span>{token.name}</span>
        </a>
      );
    }

    case "bvid":
      return (
        <a
          key={key}
          href={token.href}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-baseline gap-0.5 font-mono text-[13px] text-ink underline decoration-line-strong underline-offset-4 hover:text-accent hover:decoration-accent transition-colors duration-150 ui-focus-ring rounded-xs"
        >
          <span>{token.bvid}</span>
          <ArrowUpRight
            className="size-3 self-center shrink-0 text-ink-muted"
            strokeWidth={1.75}
            aria-hidden="true"
          />
        </a>
      );
  }
}

export function AboutRichText({
  text,
  directory = [],
  className,
  paragraphClassName,
}: AboutRichTextProps) {
  const trimmed = text.trim();
  if (!trimmed) return null;

  const blocks = parseAboutRichText(trimmed, directory).filter((block) =>
    block.lines.some((line) => line.length > 0),
  );

  if (blocks.length === 0) return null;

  return (
    <div className={cn("space-y-2.5 min-w-0", className)}>
      {blocks.map((block, blockIdx) => (
        <p
          key={blockIdx}
          className={cn(
            "text-sm text-ink-secondary leading-relaxed break-words",
            paragraphClassName,
          )}
        >
          {block.lines.map((line, lineIdx) => (
            <span key={lineIdx}>
              {lineIdx > 0 ? <br /> : null}
              {line.map((token, tokenIdx) =>
                renderToken(token, `${blockIdx}-${lineIdx}-${tokenIdx}`),
              )}
            </span>
          ))}
        </p>
      ))}
    </div>
  );
}
