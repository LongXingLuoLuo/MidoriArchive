import type { ReactNode } from "react";
import { ArrowUpRight, ExternalLink, User } from "lucide-react";
import { buildBilibiliSpaceUrl } from "@/shared/bilibili";
import { UploaderAvatar } from "@/web/components/UploaderAvatar";
import { Badge } from "@/web/components/ui";
import { cn } from "@/web/lib/utils";

const HTTP_URL_PREFIX_RE = /^https?:\/\//i;
const PURE_NUMERIC_UID_RE = /^\d{1,20}$/;

export function resolveUserProfileUrl(input: {
  uid?: string | null;
  linkUrl?: string | null;
}): string | null {
  const trimmedLink = input.linkUrl?.trim() ?? "";
  if (HTTP_URL_PREFIX_RE.test(trimmedLink)) {
    try {
      const parsed = new URL(trimmedLink);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        return trimmedLink;
      }
    } catch {
      // Invalid URL format; fall back to UID.
    }
  }

  const trimmedUid = input.uid?.trim() ?? "";
  if (PURE_NUMERIC_UID_RE.test(trimmedUid)) {
    return buildBilibiliSpaceUrl(trimmedUid);
  }

  return null;
}

export interface BiliUserIdentity {
  name: string;
  uid?: string | null;
  avatarUrl?: string | null;
  linkUrl?: string | null;
  roleLabel?: string | null;
  note?: string | null;
}

export interface BiliUserChipProps {
  name: string;
  uid?: string | null;
  linkUrl?: string | null;
  variant?: "pill" | "inline";
  prefix?: string;
  showIcon?: boolean;
  interactive?: boolean;
  title?: string;
  className?: string;
}

export function BiliUserChip({
  name,
  uid,
  linkUrl,
  variant = "pill",
  prefix,
  showIcon,
  interactive = true,
  title,
  className,
}: BiliUserChipProps) {
  const href = interactive ? resolveUserProfileUrl({ uid, linkUrl }) : null;
  const shouldShowIcon = showIcon ?? variant === "pill";
  const resolvedTitle = title ?? (prefix ? `${prefix}${name}` : name);

  const innerContent = (
    <>
      {shouldShowIcon ? (
        <User
          className="size-3 shrink-0 text-ink-muted"
          strokeWidth={1.75}
          aria-hidden="true"
        />
      ) : null}
      {prefix ? (
        <span className="shrink-0 text-ink-muted">{prefix}</span>
      ) : null}
      <span
        className={cn(
          "min-w-0 truncate",
          variant === "inline" &&
            href &&
            "group-hover/user-chip:underline underline-offset-4",
        )}
      >
        {name}
      </span>
    </>
  );

  if (variant === "inline") {
    const inlineBaseClass =
      "inline-flex items-center gap-1 min-w-0 max-w-full align-baseline text-ink-secondary";

    if (href) {
      return (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          title={resolvedTitle}
          className={cn(
            "group/user-chip",
            inlineBaseClass,
            "rounded-sm hover:text-accent transition-colors duration-150 motion-reduce:transition-none ui-focus-ring",
            className,
          )}
        >
          {innerContent}
        </a>
      );
    }

    return (
      <span title={resolvedTitle} className={cn(inlineBaseClass, className)}>
        {innerContent}
      </span>
    );
  }

  const pillBaseClass =
    "inline-flex items-center gap-1 shrink-0 min-w-0 max-w-[9.5rem] sm:max-w-[12rem] rounded-control border border-line/70 bg-surface-muted/80 px-1.5 py-0.5 text-xs font-medium leading-tight text-ink-secondary";

  if (href) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        title={resolvedTitle}
        className={cn(
          pillBaseClass,
          "hover:border-line-strong hover:bg-surface-elevated hover:text-ink transition-colors duration-150 motion-reduce:transition-none ui-focus-ring",
          className,
        )}
      >
        {innerContent}
      </a>
    );
  }

  return (
    <span title={resolvedTitle} className={cn(pillBaseClass, className)}>
      {innerContent}
    </span>
  );
}

export interface BiliUserRowProps {
  user: BiliUserIdentity;
  avatarSize?: "sm" | "md" | "lg";
  showUid?: boolean;
  interactive?: boolean;
  badge?: ReactNode;
  meta?: ReactNode;
  trailing?: ReactNode;
  className?: string;
}

export function BiliUserRow({
  user,
  avatarSize = "md",
  showUid = true,
  interactive = true,
  badge,
  meta,
  trailing,
  className,
}: BiliUserRowProps) {
  const href = interactive
    ? resolveUserProfileUrl({ uid: user.uid, linkUrl: user.linkUrl })
    : null;
  const trimmedUid = user.uid?.trim() || null;
  const trimmedRole = user.roleLabel?.trim() || null;
  const trimmedNote = user.note?.trim() || null;

  const resolvedBadge =
    badge !== undefined ? (
      badge
    ) : trimmedRole ? (
      <Badge variant="default" className="shrink-0 max-w-[9rem] truncate">
        {trimmedRole}
      </Badge>
    ) : null;

  const hasUidLine = Boolean(showUid && trimmedUid);
  const hasSecondaryLine = Boolean(hasUidLine || trimmedNote || meta);
  const nameSizeClass = avatarSize === "sm" ? "text-[13px]" : "text-sm";

  return (
    <div
      className={cn(
        "flex items-center min-w-0",
        avatarSize === "sm" ? "gap-2.5" : "gap-3",
        className,
      )}
    >
      <UploaderAvatar
        url={user.avatarUrl}
        name={user.name}
        size={avatarSize}
      />

      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex items-center gap-1.5 min-w-0">
          {href ? (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              title={user.name}
              className={cn(
                "group/user-row-link inline-flex items-center gap-1 min-w-0 max-w-full rounded-sm font-medium leading-snug text-ink hover:text-accent hover:underline underline-offset-4 transition-colors duration-150 motion-reduce:transition-none ui-focus-ring",
                nameSizeClass,
              )}
            >
              <span className="min-w-0 truncate">{user.name}</span>
              <ExternalLink
                className="size-3 shrink-0 text-ink-muted opacity-55 sm:opacity-0 transition-[opacity,color] duration-150 motion-reduce:transition-none group-hover/user-row-link:opacity-80 group-hover/user-row-link:text-accent group-focus-visible/user-row-link:opacity-80"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </a>
          ) : (
            <span
              title={user.name}
              className={cn(
                "min-w-0 truncate font-medium leading-snug text-ink",
                nameSizeClass,
              )}
            >
              {user.name}
            </span>
          )}

          {resolvedBadge ? (
            <div className="shrink-0 flex items-center">{resolvedBadge}</div>
          ) : null}
        </div>

        {hasSecondaryLine ? (
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-ink-muted min-w-0">
            {hasUidLine ? (
              <span className="shrink-0 font-mono text-[11px] tabular-nums">
                UID {trimmedUid}
              </span>
            ) : null}

            {trimmedNote ? (
              <>
                {hasUidLine ? (
                  <span
                    aria-hidden="true"
                    className="text-line-strong select-none"
                  >
                    ·
                  </span>
                ) : null}
                <span
                  title={trimmedNote}
                  className="min-w-0 truncate text-ink-secondary"
                >
                  {trimmedNote}
                </span>
              </>
            ) : null}

            {meta ? (
              <>
                {hasUidLine || trimmedNote ? (
                  <span
                    aria-hidden="true"
                    className="text-line-strong select-none"
                  >
                    ·
                  </span>
                ) : null}
                <span className="min-w-0 truncate">{meta}</span>
              </>
            ) : null}
          </div>
        ) : null}
      </div>

      {trailing ? (
        <div className="shrink-0 flex items-center gap-1.5">{trailing}</div>
      ) : null}
    </div>
  );
}

export interface BiliUserCardProps {
  user: BiliUserIdentity;
  avatarSize?: "md" | "lg";
  className?: string;
}

export function BiliUserCard({
  user,
  avatarSize = "lg",
  className,
}: BiliUserCardProps) {
  const href = resolveUserProfileUrl({ uid: user.uid, linkUrl: user.linkUrl });
  const trimmedRole = user.roleLabel?.trim() || null;
  const trimmedNote = user.note?.trim() || null;
  const alignClass = trimmedNote ? "items-start" : "items-center";

  const content = (
    <>
      <UploaderAvatar
        url={user.avatarUrl}
        name={user.name}
        size={avatarSize}
      />

      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              title={user.name}
              className={cn(
                "min-w-0 truncate text-sm font-medium leading-snug text-ink",
                href &&
                  "transition-colors duration-150 motion-reduce:transition-none group-hover:text-accent",
              )}
            >
              {user.name}
            </span>
            {trimmedRole && trimmedNote ? (
              <Badge variant="default" className="shrink-0 max-w-[8rem] truncate">
                {trimmedRole}
              </Badge>
            ) : null}
          </div>

          {href ? (
            <ArrowUpRight
              className="size-4 shrink-0 text-ink-muted transition-[transform,color] duration-150 ease-out motion-reduce:transition-none group-hover:text-accent group-hover:translate-x-[1.5px] group-hover:-translate-y-[1.5px] motion-reduce:group-hover:translate-x-0 motion-reduce:group-hover:translate-y-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
          ) : null}
        </div>

        {trimmedRole && !trimmedNote ? (
          <div className="flex items-center min-w-0">
            <Badge variant="default" className="max-w-full truncate">
              {trimmedRole}
            </Badge>
          </div>
        ) : null}

        {trimmedNote ? (
          <p
            title={trimmedNote}
            className="text-xs text-ink-secondary line-clamp-2 leading-relaxed"
          >
            {trimmedNote}
          </p>
        ) : null}
      </div>
    </>
  );

  if (href) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className={cn(
          "group ui-card-interactive p-3.5 flex gap-3 min-w-0 ui-focus-ring",
          alignClass,
          className,
        )}
      >
        {content}
      </a>
    );
  }

  return (
    <div
      className={cn(
        "p-3.5 rounded-control border border-line bg-surface flex gap-3 min-w-0",
        alignClass,
        className,
      )}
    >
      {content}
    </div>
  );
}
