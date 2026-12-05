import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import {
  AlertTriangle,
  AtSign,
  Bold,
  Link2,
  Loader2,
  Search,
  UserPlus,
} from "lucide-react";
import {
  formatMentionToken,
  sanitizeAboutLinkHref,
} from "@/shared/aboutRichText";
import { normalizeBilibiliUid } from "@/shared/bilibili";
import { resolveArtworkDisplayUrl } from "@/shared/mediaProxy";
import { lookupBilibiliUser } from "@/web/api/admin";
import { UploaderAvatar } from "@/web/components/UploaderAvatar";
import {
  Badge,
  Button,
  Input,
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverTrigger,
  Textarea,
} from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import { extractErrorMessage, isAbortError } from "@/web/pages/admin/adminUtils";

export interface AboutMentionCandidate {
  name: string;
  uid?: string | null;
  avatarUrl?: string | null;
  roleLabel?: string | null;
  linkUrl?: string | null;
}

export interface AboutRichTextFieldProps {
  id?: string;
  label?: string;
  value: string;
  onChange: (next: string) => void;
  members?: readonly AboutMentionCandidate[];
  placeholder?: string;
  rows?: number;
  maxLength?: number;
  disabled?: boolean;
  hint?: string;
  className?: string;
}

export function AboutRichTextField({
  id,
  label,
  value,
  onChange,
  members = [],
  placeholder,
  rows = 3,
  maxLength = 10000,
  disabled = false,
  hint,
  className,
}: AboutRichTextFieldProps) {
  const generatedId = useId();
  const textareaId = id ?? generatedId;
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const selectionRef = useRef<{ start: number; end: number }>({
    start: value.length,
    end: value.length,
  });

  // Link popover state
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkLabel, setLinkLabel] = useState("");
  const [linkHref, setLinkHref] = useState("");
  const [linkError, setLinkError] = useState<string | null>(null);

  // Mention popover state
  const [mentionOpen, setMentionOpen] = useState(false);
  const [mentionQuery, setMentionQuery] = useState("");
  const [mentionTriggerAt, setMentionTriggerAt] = useState<number | null>(null);
  const mentionInputRef = useRef<HTMLInputElement | null>(null);

  // Live Bilibili lookup state
  const [lookupState, setLookupState] = useState<
    | { status: "idle" }
    | { status: "loading" }
    | {
        status: "done";
        item: { uid: string; name: string; avatarUrl: string | null };
        blocked: boolean;
      }
    | { status: "error"; message: string }
  >({ status: "idle" });

  const syncSelection = () => {
    const el = textareaRef.current;
    if (!el) return;
    selectionRef.current = {
      start: el.selectionStart ?? value.length,
      end: el.selectionEnd ?? value.length,
    };
  };

  const insertTextAt = (
    start: number,
    end: number,
    inserted: string,
    innerSelectOffset?: { start: number; end: number },
  ) => {
    const next = value.slice(0, start) + inserted + value.slice(end);
    onChange(next);
    const nextStart = innerSelectOffset
      ? start + innerSelectOffset.start
      : start + inserted.length;
    const nextEnd = innerSelectOffset
      ? start + innerSelectOffset.end
      : start + inserted.length;
    selectionRef.current = { start: nextStart, end: nextEnd };
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(nextStart, nextEnd);
    });
  };

  const handleBold = () => {
    if (disabled) return;
    syncSelection();
    const { start, end } = selectionRef.current;
    if (end > start) {
      const selected = value.slice(start, end);
      insertTextAt(start, end, `**${selected}**`);
    } else {
      insertTextAt(start, end, "**加粗文本**", { start: 2, end: 6 });
    }
  };

  const handleOpenLinkPopover = (nextOpen: boolean) => {
    setLinkOpen(nextOpen);
    if (nextOpen) {
      syncSelection();
      const { start, end } = selectionRef.current;
      setLinkLabel(end > start ? value.slice(start, end) : "");
      setLinkHref("");
      setLinkError(null);
    }
  };

  const handleInsertLink = (event: FormEvent) => {
    event.preventDefault();
    const trimmedLabel = linkLabel.trim();
    const safe = sanitizeAboutLinkHref(linkHref);
    if (!trimmedLabel) {
      setLinkError("请填写链接显示文案");
      return;
    }
    if (!safe) {
      setLinkError("请输入有效的 http(s):// 外链或站内路径（如 /credits）");
      return;
    }
    const { start, end } = selectionRef.current;
    insertTextAt(start, end, `[${trimmedLabel}](${safe.href})`);
    setLinkOpen(false);
  };

  const openMentionPopover = (triggerAt: number | null) => {
    setMentionTriggerAt(triggerAt);
    setMentionQuery("");
    setLookupState({ status: "idle" });
    setMentionOpen(true);
  };

  const handleTextareaChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    const nextValue = event.target.value;
    const pos = event.target.selectionStart ?? nextValue.length;
    selectionRef.current = {
      start: pos,
      end: event.target.selectionEnd ?? pos,
    };

    const typedSingleAt =
      nextValue.length === value.length + 1 &&
      pos > 0 &&
      nextValue[pos - 1] === "@";

    onChange(nextValue);

    if (typedSingleAt && !disabled) {
      openMentionPopover(pos - 1);
    }
  };

  const normalizedQueryUid = useMemo(
    () => normalizeBilibiliUid(mentionQuery),
    [mentionQuery],
  );

  useEffect(() => {
    if (!mentionOpen || !normalizedQueryUid) {
      setLookupState({ status: "idle" });
      return;
    }
    const controller = new AbortController();
    setLookupState({ status: "loading" });
    const timer = window.setTimeout(() => {
      lookupBilibiliUser(normalizedQueryUid, controller.signal)
        .then((res) => {
          if (controller.signal.aborted) return;
          setLookupState({
            status: "done",
            item: res.item,
            blocked: res.blocked,
          });
        })
        .catch((err: unknown) => {
          if (isAbortError(err)) return;
          setLookupState({
            status: "error",
            message: extractErrorMessage(err),
          });
        });
    }, 240);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [mentionOpen, normalizedQueryUid]);

  const filteredMembers = useMemo(() => {
    const q = mentionQuery.trim().toLowerCase();
    const list = q
      ? members.filter(
          (m) =>
            m.name.toLowerCase().includes(q) ||
            (m.uid && m.uid.toLowerCase().includes(q)) ||
            (m.roleLabel && m.roleLabel.toLowerCase().includes(q)),
        )
      : members;
    return list.slice(0, 10);
  }, [members, mentionQuery]);

  const insertMentionToken = (token: string) => {
    const { start, end } = selectionRef.current;
    const replaceStart =
      mentionTriggerAt !== null &&
      mentionTriggerAt >= 0 &&
      value[mentionTriggerAt] === "@"
        ? mentionTriggerAt
        : start;
    const replaceEnd =
      mentionTriggerAt !== null &&
      mentionTriggerAt >= 0 &&
      value[mentionTriggerAt] === "@"
        ? mentionTriggerAt + 1
        : end;
    setMentionOpen(false);
    setMentionTriggerAt(null);
    insertTextAt(replaceStart, replaceEnd, `${token} `);
  };

  const handleSelectMember = (member: AboutMentionCandidate) => {
    const uid = member.uid?.trim();
    if (uid && /^\d+$/.test(uid)) {
      insertMentionToken(formatMentionToken(member.name, uid));
    } else {
      insertMentionToken(`@${member.name.trim()}`);
    }
  };

  return (
    <div className={cn("space-y-1.5 min-w-0", className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {label ? (
          <label
            htmlFor={textareaId}
            className="text-xs font-medium text-ink-secondary"
          >
            {label}
          </label>
        ) : (
          <span />
        )}

        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={disabled}
            onClick={handleBold}
            title="加粗选中文本"
            aria-label="加粗"
            className="h-6 px-2 text-xs"
          >
            <Bold className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span>加粗</span>
          </Button>

          <Popover open={linkOpen} onOpenChange={handleOpenLinkPopover}>
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={disabled}
                title="插入链接"
                aria-label="插入链接"
                className="h-6 px-2 text-xs"
              >
                <Link2 className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>链接</span>
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-72 p-3">
              <form onSubmit={handleInsertLink} className="space-y-2.5">
                <p className="text-xs font-medium text-ink">插入链接</p>
                <div className="space-y-1.5">
                  <Input
                    type="text"
                    value={linkLabel}
                    onChange={(e) => {
                      setLinkLabel(e.target.value);
                      setLinkError(null);
                    }}
                    placeholder="显示文案（如：致谢名单）"
                    className="h-8 text-xs"
                    autoFocus
                  />
                  <Input
                    type="text"
                    value={linkHref}
                    onChange={(e) => {
                      setLinkHref(e.target.value);
                      setLinkError(null);
                    }}
                    placeholder="https://... 或 /credits"
                    className="h-8 text-xs font-mono"
                  />
                </div>
                {linkError ? (
                  <p className="text-xs text-status-danger">{linkError}</p>
                ) : null}
                <div className="flex justify-end gap-1.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setLinkOpen(false)}
                  >
                    取消
                  </Button>
                  <Button type="submit" size="sm">
                    插入
                  </Button>
                </div>
              </form>
            </PopoverContent>
          </Popover>

          <Popover
            open={mentionOpen}
            onOpenChange={(nextOpen) => {
              setMentionOpen(nextOpen);
              if (!nextOpen) {
                setMentionTriggerAt(null);
              }
            }}
          >
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={disabled}
                onClick={() => {
                  syncSelection();
                  openMentionPopover(null);
                }}
                title="插入 @ B 站用户提及"
                aria-label="@ 提及"
                className="h-6 px-2 text-xs"
              >
                <AtSign className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>提及</span>
              </Button>
            </PopoverTrigger>
            <PopoverAnchor asChild>
              <span className="sr-only" />
            </PopoverAnchor>
            <PopoverContent
              align="end"
              className="w-80 p-2.5 space-y-2"
              onOpenAutoFocus={(event) => {
                event.preventDefault();
                mentionInputRef.current?.focus();
              }}
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                textareaRef.current?.focus();
              }}
            >
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-ink-muted"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <Input
                  ref={mentionInputRef}
                  type="text"
                  value={mentionQuery}
                  onChange={(e) => setMentionQuery(e.target.value)}
                  placeholder="搜成员，或输入 B 站 UID / 空间链接"
                  className="h-8 pl-8 text-xs"
                />
              </div>

              {normalizedQueryUid ? (
                <div className="rounded-control border border-line bg-surface-muted/50 p-2 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[11px] text-ink-muted">
                    <span>B 站用户实时查询</span>
                    <span className="font-mono tabular-nums">
                      UID {normalizedQueryUid}
                    </span>
                  </div>
                  {lookupState.status === "loading" ? (
                    <div className="flex items-center gap-1.5 text-xs text-ink-secondary py-1">
                      <Loader2
                        className="size-3.5 animate-spin"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <span>正在查询用户信息…</span>
                    </div>
                  ) : lookupState.status === "error" ? (
                    <p className="text-xs text-status-danger">
                      {lookupState.message}
                    </p>
                  ) : lookupState.status === "done" ? (
                    <button
                      type="button"
                      onClick={() =>
                        insertMentionToken(
                          formatMentionToken(
                            lookupState.item.name,
                            lookupState.item.uid,
                          ),
                        )
                      }
                      className="w-full flex items-center justify-between gap-2 rounded-sm px-2 py-1.5 text-left hover:bg-surface-elevated transition-colors cursor-pointer ui-focus-ring"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <UploaderAvatar
                          url={resolveArtworkDisplayUrl(lookupState.item.avatarUrl)}
                          name={lookupState.item.name}
                          size="xs"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-ink truncate">
                            {lookupState.item.name}
                          </p>
                          <p className="text-[11px] font-mono tabular-nums text-ink-muted">
                            UID {lookupState.item.uid}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {lookupState.blocked ? (
                          <Badge variant="warn">
                            <AlertTriangle className="size-3" strokeWidth={1.75} aria-hidden="true" />
                            <span>黑名单</span>
                          </Badge>
                        ) : null}
                        <UserPlus className="size-3.5 text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
                      </div>
                    </button>
                  ) : null}
                </div>
              ) : null}

              <div className="max-h-52 overflow-y-auto space-y-0.5">
                <p className="px-1.5 py-0.5 text-[11px] font-medium text-ink-muted">
                  站内已知成员
                </p>
                {filteredMembers.length === 0 ? (
                  <p className="px-1.5 py-2 text-xs text-ink-muted">
                    未找到匹配的站内成员，可直接输入 B 站 UID 查询。
                  </p>
                ) : (
                  filteredMembers.map((member, idx) => (
                    <button
                      key={`${member.name}-${member.uid ?? idx}`}
                      type="button"
                      onClick={() => handleSelectMember(member)}
                      className="w-full flex items-center justify-between gap-2 rounded-sm px-2 py-1.5 text-left hover:bg-surface-muted transition-colors cursor-pointer ui-focus-ring"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <UploaderAvatar
                          url={resolveArtworkDisplayUrl(member.avatarUrl)}
                          name={member.name}
                          size="xs"
                        />
                        <span className="text-xs font-medium text-ink truncate">
                          {member.name}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {member.roleLabel ? (
                          <Badge variant="default" className="text-[10px]">
                            {member.roleLabel}
                          </Badge>
                        ) : null}
                        {member.uid ? (
                          <span className="text-[10px] font-mono tabular-nums text-ink-muted">
                            {member.uid}
                          </span>
                        ) : null}
                      </div>
                    </button>
                  ))
                )}
              </div>
            </PopoverContent>
          </Popover>
        </div>
      </div>

      <Textarea
        ref={textareaRef}
        id={textareaId}
        rows={rows}
        maxLength={maxLength}
        disabled={disabled}
        value={value}
        placeholder={placeholder}
        onChange={handleTextareaChange}
        onSelect={syncSelection}
        onClick={syncSelection}
        onKeyUp={syncSelection}
      />

      {hint ? (
        <p className="text-[11px] text-ink-muted leading-snug">{hint}</p>
      ) : null}
    </div>
  );
}
