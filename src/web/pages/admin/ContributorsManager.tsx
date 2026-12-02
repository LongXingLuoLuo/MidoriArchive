import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  Copy,
  Edit3,
  ExternalLink,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { siteConfig } from "@/config/site.config";
import {
  buildBilibiliSpaceUrl,
  normalizeBilibiliUid,
} from "@/shared/bilibili";
import type { ContributorDto } from "@/shared/types";
import {
  AdminApiError,
  createContributor,
  deleteContributor,
  listContributors,
  syncContributor,
  updateContributor,
} from "@/web/api/admin";
import { UploaderAvatar } from "@/web/components/UploaderAvatar";
import {
  AdminConfirmDialog,
  AdminPageHeader,
  AdminStateView,
} from "@/web/components/admin";
import {
  BiliUserRow,
  resolveUserProfileUrl,
} from "@/web/components/domain";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  toast,
} from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import { AdminModal } from "@/web/pages/admin/AdminModal";
import { extractErrorMessage, isAbortError } from "@/web/pages/admin/adminUtils";

interface ContributorFormState {
  uid: string;
  name: string;
  role: string;
  contributionNote: string;
  linkUrl: string;
}

interface ContributorFormErrors {
  uid?: string;
  name?: string;
  role?: string;
  linkUrl?: string;
}

const EMPTY_FORM: ContributorFormState = {
  uid: "",
  name: "",
  role: siteConfig.contributorRolePresets[0],
  contributionNote: "",
  linkUrl: "",
};

const ALL_ROLES_VALUE = "__all__";

function contributorToForm(item: ContributorDto): ContributorFormState {
  return {
    uid: item.uid ?? "",
    name: item.name,
    role: item.role,
    contributionNote: item.contributionNote ?? "",
    linkUrl: item.linkUrl ?? "",
  };
}

function formatCompactLinkUrl(linkUrl: string): string {
  return linkUrl.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
}

export function ContributorsManager() {
  const [searchInput, setSearchInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("");

  const [contributors, setContributors] = useState<ContributorDto[]>([]);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [fetching, setFetching] = useState(true);
  const [showRefreshing, setShowRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // 行内快捷交互（说明直编、角色切换、同步、复制 UID）
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [savingNoteIds, setSavingNoteIds] = useState<Record<string, boolean>>(
    {},
  );
  const [savingRoleIds, setSavingRoleIds] = useState<Record<string, boolean>>(
    {},
  );
  const pendingMutationsRef = useRef<Set<string>>(new Set());
  const skipBlurCommitRef = useRef<Set<string>>(new Set());
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [copiedUid, setCopiedUid] = useState<string | null>(null);
  const copiedTimerRef = useRef<number | null>(null);

  // 新建 / 编辑弹窗
  const [modalMode, setModalMode] = useState<"closed" | "create" | "edit">(
    "closed",
  );
  const [editingItem, setEditingItem] = useState<ContributorDto | null>(null);
  const [form, setForm] = useState<ContributorFormState>(EMPTY_FORM);
  const [formErrors, setFormErrors] = useState<ContributorFormErrors>({});
  const [showManualFields, setShowManualFields] = useState(false);
  const [saving, setSaving] = useState(false);

  // 删除确认弹窗
  const [deleteTarget, setDeleteTarget] = useState<ContributorDto | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    if (!hasLoaded || !fetching) {
      setShowRefreshing(false);
      return;
    }
    const timer = window.setTimeout(() => setShowRefreshing(true), 150);
    return () => window.clearTimeout(timer);
  }, [hasLoaded, fetching]);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
    };
  }, []);

  const loadContributors = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setFetching(true);
    setLoadError(null);
    try {
      const items = await listContributors(
        debouncedQuery || undefined,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setContributors(items);
      setNoteDrafts((prev) => {
        const next: Record<string, string> = {};
        for (const item of items) {
          next[item.id] = pendingMutationsRef.current.has(`${item.id}:note`)
            ? (prev[item.id] ?? item.contributionNote ?? "")
            : (item.contributionNote ?? "");
        }
        return next;
      });
      setHasLoaded(true);
    } catch (err) {
      if (controller.signal.aborted || isAbortError(err)) return;
      setLoadError(extractErrorMessage(err));
    } finally {
      if (!controller.signal.aborted) setFetching(false);
    }
  }, [debouncedQuery]);

  useEffect(() => {
    void loadContributors();
    return () => {
      abortRef.current?.abort();
    };
  }, [loadContributors]);

  const roleFilterOptions = useMemo(() => {
    const seen = new Set<string>();
    const options: string[] = [];
    const appendRole = (role: string) => {
      const trimmed = role.trim();
      if (!trimmed || seen.has(trimmed)) return;
      seen.add(trimmed);
      options.push(trimmed);
    };

    for (const preset of siteConfig.contributorRolePresets) {
      appendRole(preset);
    }
    for (const item of contributors) {
      appendRole(item.role);
    }
    if (roleFilter) {
      appendRole(roleFilter);
    }
    return options;
  }, [contributors, roleFilter]);

  const filteredItems = useMemo(() => {
    if (!roleFilter) return contributors;
    return contributors.filter((item) => item.role.trim() === roleFilter);
  }, [contributors, roleFilter]);

  const showInitialSkeleton = !hasLoaded && fetching;
  const hasFilters = Boolean(searchInput.trim() || roleFilter);

  const headerCount = useMemo(() => {
    if (showInitialSkeleton) return "...";
    if (!hasLoaded || contributors.length === 0) return null;
    if (roleFilter && filteredItems.length !== contributors.length) {
      return `${filteredItems.length} / ${contributors.length} 位`;
    }
    return filteredItems.length > 0 ? `${filteredItems.length} 位` : null;
  }, [
    showInitialSkeleton,
    hasLoaded,
    contributors.length,
    roleFilter,
    filteredItems.length,
  ]);

  const handleResetFilters = () => {
    setSearchInput("");
    setDebouncedQuery("");
    setRoleFilter("");
  };

  const openCreate = () => {
    setModalMode("create");
    setEditingItem(null);
    setForm({
      ...EMPTY_FORM,
      role: roleFilter || siteConfig.contributorRolePresets[0],
    });
    setFormErrors({});
    setShowManualFields(false);
  };

  const openEdit = (item: ContributorDto) => {
    setModalMode("edit");
    setEditingItem(item);
    setForm(contributorToForm(item));
    setFormErrors({});
    setShowManualFields(true);
  };

  const closeModal = () => {
    if (saving) return;
    setModalMode("closed");
    setEditingItem(null);
    setShowManualFields(false);
    setFormErrors({});
  };

  const handleCopyUid = async (uid: string) => {
    let copied = false;
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(uid);
        copied = true;
      } catch {
        copied = false;
      }
    }
    if (!copied && typeof document !== "undefined") {
      const textarea = document.createElement("textarea");
      textarea.value = uid;
      textarea.setAttribute("readonly", "");
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      textarea.style.pointerEvents = "none";
      document.body.appendChild(textarea);
      textarea.select();
      try {
        copied = document.execCommand("copy");
      } catch {
        copied = false;
      } finally {
        document.body.removeChild(textarea);
      }
    }

    if (!copied) {
      toast.error("复制失败，请手动复制 UID");
      return;
    }

    setCopiedUid(uid);
    if (copiedTimerRef.current !== null) {
      window.clearTimeout(copiedTimerRef.current);
    }
    copiedTimerRef.current = window.setTimeout(() => {
      setCopiedUid((prev) => (prev === uid ? null : prev));
      copiedTimerRef.current = null;
    }, 1600);
    toast.success(`已复制 UID ${uid}`);
  };

  const handleInlineNoteCommit = async (item: ContributorDto) => {
    if (skipBlurCommitRef.current.has(item.id)) {
      skipBlurCommitRef.current.delete(item.id);
      return;
    }

    const lockKey = `${item.id}:note`;
    if (pendingMutationsRef.current.has(lockKey)) return;

    const rawDraft = noteDrafts[item.id] ?? item.contributionNote ?? "";
    const trimmed = rawDraft.trim();
    const nextNote = trimmed || null;
    const prevNote = item.contributionNote?.trim() || null;

    if (nextNote === prevNote) {
      if (rawDraft !== (prevNote ?? "")) {
        setNoteDrafts((prev) => ({ ...prev, [item.id]: prevNote ?? "" }));
      }
      return;
    }

    pendingMutationsRef.current.add(lockKey);
    setSavingNoteIds((prev) => ({ ...prev, [item.id]: true }));
    setContributors((prev) =>
      prev.map((row) =>
        row.id === item.id ? { ...row, contributionNote: nextNote } : row,
      ),
    );
    setNoteDrafts((prev) => ({ ...prev, [item.id]: nextNote ?? "" }));

    try {
      const updated = await updateContributor(item.id, {
        contributionNote: nextNote,
      });
      setContributors((prev) =>
        prev.map((row) =>
          row.id === item.id
            ? {
                ...row,
                contributionNote: updated.contributionNote,
                updatedAt: updated.updatedAt,
              }
            : row,
        ),
      );
      setNoteDrafts((prev) => ({
        ...prev,
        [item.id]: updated.contributionNote ?? "",
      }));
      toast.success(
        nextNote === null
          ? `已清空「${updated.name}」的贡献说明`
          : `已更新「${updated.name}」的贡献说明`,
      );
    } catch (err) {
      setContributors((prev) =>
        prev.map((row) =>
          row.id === item.id ? { ...row, contributionNote: prevNote } : row,
        ),
      );
      setNoteDrafts((prev) => ({ ...prev, [item.id]: prevNote ?? "" }));
      toast.error(extractErrorMessage(err));
    } finally {
      pendingMutationsRef.current.delete(lockKey);
      setSavingNoteIds((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
    }
  };

  const handleInlineRoleChange = async (
    item: ContributorDto,
    nextRole: string,
  ) => {
    const normalizedRole = nextRole.trim();
    if (!normalizedRole || item.role.trim() === normalizedRole) return;

    const lockKey = `${item.id}:role`;
    if (pendingMutationsRef.current.has(lockKey)) return;

    pendingMutationsRef.current.add(lockKey);
    setSavingRoleIds((prev) => ({ ...prev, [item.id]: true }));
    const prevRole = item.role;

    setContributors((prev) =>
      prev.map((row) =>
        row.id === item.id ? { ...row, role: normalizedRole } : row,
      ),
    );

    try {
      const updated = await updateContributor(item.id, {
        role: normalizedRole,
      });
      setContributors((prev) =>
        prev.map((row) =>
          row.id === item.id
            ? { ...row, role: updated.role, updatedAt: updated.updatedAt }
            : row,
        ),
      );
      toast.success(`已将「${updated.name}」的角色调整为「${updated.role}」`);
    } catch (err) {
      setContributors((prev) =>
        prev.map((row) =>
          row.id === item.id ? { ...row, role: prevRole } : row,
        ),
      );
      toast.error(extractErrorMessage(err));
    } finally {
      pendingMutationsRef.current.delete(lockKey);
      setSavingRoleIds((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
    }
  };

  const trimmedUid = form.uid.trim();
  const normalizedUid = trimmedUid ? normalizeBilibiliUid(trimmedUid) : null;
  const trimmedName = form.name.trim();
  const trimmedRole = form.role.trim();
  const trimmedLink = form.linkUrl.trim();
  const isCreateMode = modalMode === "create";
  const willAutoFetch =
    isCreateMode && Boolean(normalizedUid) && !trimmedName;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const errors: ContributorFormErrors = {};

    if (trimmedUid && !normalizedUid) {
      errors.uid = "请输入纯数字 UID 或 B 站空间链接";
    }
    if (!trimmedRole) {
      errors.role = "请填写或选择贡献角色";
    }
    if (trimmedLink && !/^https?:\/\//i.test(trimmedLink)) {
      errors.linkUrl = "主页链接需以 http:// 或 https:// 开头";
    }
    if (isCreateMode && !normalizedUid && !trimmedName) {
      setShowManualFields(true);
      errors.name = "未填 B 站 UID 时请填写贡献者名称";
    }
    if (modalMode === "edit" && !trimmedName) {
      errors.name = "请填写贡献者名称";
    }

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      return;
    }

    setFormErrors({});
    setSaving(true);
    try {
      const basePayload = {
        uid: normalizedUid,
        role: trimmedRole,
        contributionNote: form.contributionNote.trim() || null,
        linkUrl: trimmedLink || null,
      };
      if (modalMode === "edit" && editingItem) {
        const updated = await updateContributor(editingItem.id, {
          ...basePayload,
          name: trimmedName,
        });
        toast.success(`已更新贡献者「${updated.name}」`);
      } else {
        const created = await createContributor(
          trimmedName ? { ...basePayload, name: trimmedName } : basePayload,
        );
        toast.success(
          willAutoFetch
            ? `已自动拉取 B 站资料并添加「${created.name}」`
            : `已添加贡献者「${created.name}」`,
        );
      }
      setModalMode("closed");
      setEditingItem(null);
      await loadContributors();
    } catch (err) {
      if (
        err instanceof AdminApiError &&
        (err.status === 404 || err.status === 502)
      ) {
        setShowManualFields(true);
      }
      toast.error(extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleSync = async (item: ContributorDto) => {
    if (!item.uid) return;
    setSyncingId(item.id);
    try {
      const updated = await syncContributor(item.id);
      setContributors((prev) =>
        prev.map((c) => (c.id === updated.id ? updated : c)),
      );
      toast.success(`已同步「${updated.name}」的最新 B 站头像与昵称`);
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setSyncingId((prev) => (prev === item.id ? null : prev));
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleting(true);
    try {
      await deleteContributor(target.id);
      setDeleteTarget(null);
      setContributors((prev) => prev.filter((c) => c.id !== target.id));
      setNoteDrafts((prev) => {
        const next = { ...prev };
        delete next[target.id];
        return next;
      });
      toast.success(`已从感谢名单移除「${target.name}」`);
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-4 min-w-0">
      {/* 单行合并页头 + 左锚定一体化筛选条（确保任意筛选交互 0px 位移） */}
      <AdminPageHeader
        title="贡献者与特别鸣谢"
        count={headerCount}
        titleIndicator={
          showRefreshing && fetching ? (
            <Loader2
              className="size-3 animate-spin text-ink-muted"
              aria-hidden="true"
            />
          ) : null
        }
        actions={
          <>
            {hasFilters ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={handleResetFilters}
                className="text-ink-secondary hover:text-status-danger"
              >
                <RotateCcw
                  className="size-3.5"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                清空筛选
              </Button>
            ) : null}
            <Button
              variant="ghost"
              size="sm"
              asChild
              className="text-ink-secondary hover:text-ink"
            >
              <a href="/about" target="_blank" rel="noopener noreferrer">
                查看关于页
                <ArrowUpRight
                  className="size-3.5"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </a>
            </Button>
            <Button size="sm" onClick={openCreate}>
              <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
              添加贡献者
            </Button>
          </>
        }
        filters={
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            {/* 左锚定定宽搜索框 */}
            <div className="relative w-full sm:w-64 shrink-0">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-ink-muted"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="搜索贡献者昵称、UID 或说明"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    setDebouncedQuery(searchInput.trim());
                  }
                }}
                placeholder="搜索昵称、UID 或说明..."
                className="flex h-8 w-full rounded-md border border-transparent bg-surface-muted/75 pl-8 pr-7 text-base sm:text-[13px] text-ink placeholder:text-ink-muted transition-[background-color,border-color] duration-150 hover:bg-surface-muted focus:border-line-strong focus:bg-surface focus:outline-none"
              />
              {searchInput ? (
                <button
                  type="button"
                  aria-label="清空搜索词"
                  onClick={() => {
                    setSearchInput("");
                    setDebouncedQuery("");
                  }}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex size-5 items-center justify-center rounded-md text-ink-muted hover:text-ink cursor-pointer"
                >
                  <X
                    className="size-3.5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                </button>
              ) : null}
            </div>

            {/* 紧邻搜索框右侧：角色本地筛选 */}
            <div className="w-32 sm:w-36 shrink-0">
              <Select
                value={roleFilter || ALL_ROLES_VALUE}
                onValueChange={(val) =>
                  setRoleFilter(val === ALL_ROLES_VALUE ? "" : val)
                }
              >
                <SelectTrigger
                  aria-label="按贡献角色筛选"
                  className="h-8 border-transparent bg-surface-muted/75 shadow-none hover:bg-surface-muted"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_ROLES_VALUE}>全部角色</SelectItem>
                  {roleFilterOptions.map((role) => (
                    <SelectItem key={role} value={role}>
                      {role}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        }
      />

      {/* 一体卡片紧凑行列表 */}
      <section
        className={cn(
          "@container min-w-0 transition-opacity duration-150",
          showRefreshing && fetching && "opacity-65",
        )}
      >
        {showInitialSkeleton ? (
          <div className="rounded-card border border-line bg-surface overflow-hidden divide-y divide-line">
            {Array.from({ length: 5 }).map((_, idx) => (
              <div
                key={idx}
                aria-hidden="true"
                className="flex flex-col gap-2.5 @[680px]:flex-row @[680px]:items-center @[680px]:gap-4 px-3.5 py-2.5 min-w-0"
              >
                <div className="flex items-center gap-3 min-w-0 @[680px]:w-[220px] @[820px]:w-[260px] @[680px]:shrink-0">
                  <Skeleton className="size-9 rounded-full shrink-0" />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <Skeleton className="h-3.5 w-28 max-w-[75%]" />
                    <Skeleton className="h-3 w-20 max-w-[55%]" />
                  </div>
                </div>
                <div className="pl-12 @[680px]:pl-0 min-w-0 flex-1">
                  <Skeleton className="h-4 w-48 max-w-[85%]" />
                </div>
                <div className="flex items-center justify-between @[680px]:justify-end gap-2 pt-2 border-t border-line/60 @[680px]:pt-0 @[680px]:border-t-0 shrink-0">
                  <div className="@[680px]:w-[104px] flex items-center shrink-0">
                    <Skeleton className="h-7 w-20 rounded-md" />
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <Skeleton className="size-7 rounded-md" />
                    <Skeleton className="size-7 rounded-md" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : loadError ? (
          <div className="rounded-card border border-line bg-surface overflow-hidden">
            <AdminStateView
              variant="error"
              message={loadError}
              onRetry={() => void loadContributors()}
            />
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="rounded-card border border-line bg-surface overflow-hidden">
            <AdminStateView
              variant="empty"
              message={
                hasFilters
                  ? "没有匹配当前筛选条件的贡献者记录。"
                  : "暂无贡献者记录，点击右上角按钮添加。"
              }
              action={
                hasFilters ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleResetFilters}
                  >
                    清空筛选
                  </Button>
                ) : (
                  <Button size="sm" onClick={openCreate}>
                    <Plus
                      className="size-3.5"
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                    添加贡献者
                  </Button>
                )
              }
            />
          </div>
        ) : (
          <div className="rounded-card border border-line bg-surface overflow-hidden divide-y divide-line">
            {filteredItems.map((item) => {
              const isSyncing = syncingId === item.id;
              const isNoteSaving = Boolean(savingNoteIds[item.id]);
              const isRoleSaving = Boolean(savingRoleIds[item.id]);
              const isCopied = Boolean(item.uid && copiedUid === item.uid);
              const profileHref = resolveUserProfileUrl({
                uid: item.uid,
                linkUrl: item.linkUrl,
              });
              const draftNote =
                noteDrafts[item.id] ?? item.contributionNote ?? "";
              const trimmedItemRole = item.role.trim();
              const isCustomRole =
                Boolean(trimmedItemRole) &&
                !(siteConfig.contributorRolePresets as readonly string[]).includes(
                  trimmedItemRole,
                );

              return (
                <article
                  key={item.id}
                  className="relative group/contrib-row flex flex-col gap-2.5 @[680px]:flex-row @[680px]:items-center @[680px]:gap-4 px-3.5 py-2.5 min-w-0 transition-colors duration-150 hover:bg-surface-muted/35"
                >
                  {/* 整行无障碍主触发按钮（打开编辑弹窗） */}
                  <button
                    type="button"
                    onClick={() => openEdit(item)}
                    aria-label={`编辑贡献者：${item.name}`}
                    className="absolute inset-0 z-0 cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
                  />

                  {/* 左侧主身份区：36px 头像 + 昵称外链 + 一键复制 UID / 精简域名 */}
                  <div className="flex items-center gap-3 min-w-0 @[680px]:w-[220px] @[820px]:w-[260px] @[680px]:shrink-0">
                    <UploaderAvatar
                      url={item.avatarUrl}
                      name={item.name}
                      size="md"
                      className="size-9!"
                    />

                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {profileHref ? (
                          <a
                            href={profileHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={item.name}
                            className="relative z-10 group/contrib-link inline-flex items-center gap-1 min-w-0 max-w-full rounded-sm text-[13px] font-semibold leading-snug text-ink hover:text-accent hover:underline underline-offset-4 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                          >
                            <span className="min-w-0 truncate">{item.name}</span>
                            <ExternalLink
                              className="size-3 shrink-0 text-ink-muted opacity-0 transition-[opacity,color] duration-150 group-hover/contrib-link:opacity-80 group-hover/contrib-link:text-accent group-focus-visible/contrib-link:opacity-80"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          </a>
                        ) : (
                          <span
                            title={item.name}
                            className="min-w-0 truncate text-[13px] font-semibold leading-snug text-ink"
                          >
                            {item.name}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center min-w-0">
                        {item.uid ? (
                          <button
                            type="button"
                            onClick={() => void handleCopyUid(item.uid!)}
                            title="点击复制 UID"
                            aria-label={`复制 UID ${item.uid}`}
                            className="relative z-10 group/uid inline-flex items-center gap-1 rounded-sm font-mono text-[11px] tabular-nums text-ink-muted hover:text-ink transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
                          >
                            <span>UID {item.uid}</span>
                            {isCopied ? (
                              <Check
                                className="size-3 shrink-0 text-status-ok"
                                strokeWidth={2}
                                aria-hidden="true"
                              />
                            ) : (
                              <Copy
                                className="size-3 shrink-0 text-ink-muted opacity-0 transition-opacity duration-150 group-hover/uid:opacity-80 group-focus-visible/uid:opacity-80"
                                strokeWidth={1.75}
                                aria-hidden="true"
                              />
                            )}
                          </button>
                        ) : (
                          <span
                            title={item.linkUrl ?? undefined}
                            className="min-w-0 truncate font-mono text-[11px] text-ink-muted"
                          >
                            {item.linkUrl
                              ? formatCompactLinkUrl(item.linkUrl)
                              : "站内致谢"}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* 中间贡献说明区：Ghost Click-to-Edit 行内直编 */}
                  <div className="pl-12 @[680px]:pl-0 min-w-0 flex-1">
                    <div className="relative z-10 group/note flex items-center h-8 sm:h-7 rounded-md border border-transparent bg-transparent px-2 -mx-2 @[680px]:mx-0 transition-colors duration-150 hover:bg-surface-muted/60 hover:border-line/80 focus-within:bg-surface focus-within:border-line-strong min-w-0">
                      <input
                        id={`contrib-note-inline-${item.id}`}
                        type="text"
                        aria-label={`「${item.name}」的贡献说明`}
                        title={draftNote || undefined}
                        placeholder="添加贡献说明..."
                        value={draftNote}
                        disabled={isNoteSaving}
                        onChange={(e) => {
                          const value = e.target.value;
                          setNoteDrafts((prev) => ({
                            ...prev,
                            [item.id]: value,
                          }));
                        }}
                        onBlur={() => void handleInlineNoteCommit(item)}
                        onKeyDown={(e) => {
                          if (e.nativeEvent.isComposing || e.keyCode === 229) {
                            return;
                          }
                          if (e.key === "Enter") {
                            e.preventDefault();
                            e.currentTarget.blur();
                          } else if (e.key === "Escape") {
                            e.preventDefault();
                            skipBlurCommitRef.current.add(item.id);
                            setNoteDrafts((prev) => ({
                              ...prev,
                              [item.id]: item.contributionNote ?? "",
                            }));
                            e.currentTarget.blur();
                          }
                        }}
                        className="h-full w-full min-w-0 bg-transparent text-base sm:text-xs text-ink-secondary focus:text-ink placeholder:text-ink-muted/60 focus:outline-none disabled:opacity-60"
                      />
                      {isNoteSaving ? (
                        <Loader2
                          className="size-3 ml-1.5 shrink-0 animate-spin text-ink-muted"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      ) : (
                        <Pencil
                          className="size-3 ml-1.5 shrink-0 text-ink-muted/70 opacity-0 group-hover/contrib-row:opacity-100 group-hover/note:opacity-100 group-focus-within/note:opacity-0 transition-opacity duration-150 pointer-events-none"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      )}
                    </div>
                  </div>

                  {/* 右侧定槽控制区：角色行内下拉 + 快捷刷新与更多菜单 */}
                  <div className="relative z-10 flex items-center justify-between @[680px]:justify-end gap-2 pt-2 border-t border-line/60 @[680px]:pt-0 @[680px]:border-t-0 shrink-0 min-w-0">
                    {/* 角色快捷切换槽（外槽定宽，内按钮文案与箭头左向紧贴） */}
                    <div className="@[680px]:w-[104px] flex items-center shrink-0 min-w-0">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button
                            type="button"
                            disabled={isSyncing || isRoleSaving}
                            aria-label={`切换「${item.name}」贡献角色`}
                            className="inline-flex h-7 max-w-full items-center justify-start gap-1 rounded-md px-2 text-xs font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink transition-colors duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
                          >
                            <span className="truncate">{item.role}</span>
                            <ChevronDown
                              className="size-3 shrink-0 text-ink-muted"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start" className="w-36">
                          {siteConfig.contributorRolePresets.map((preset) => (
                            <DropdownMenuItem
                              key={preset}
                              onSelect={() =>
                                void handleInlineRoleChange(item, preset)
                              }
                            >
                              <span className="flex-1 truncate">{preset}</span>
                              {trimmedItemRole === preset ? (
                                <Check
                                  className="size-3.5 text-ink shrink-0"
                                  strokeWidth={1.75}
                                  aria-hidden="true"
                                />
                              ) : null}
                            </DropdownMenuItem>
                          ))}
                          {isCustomRole ? (
                            <DropdownMenuItem
                              onSelect={() =>
                                void handleInlineRoleChange(
                                  item,
                                  trimmedItemRole,
                                )
                              }
                            >
                              <span className="flex-1 truncate">
                                {trimmedItemRole}
                              </span>
                              <Check
                                className="size-3.5 text-ink shrink-0"
                                strokeWidth={1.75}
                                aria-hidden="true"
                              />
                            </DropdownMenuItem>
                          ) : null}
                          <DropdownMenuSeparator />
                          <DropdownMenuItem onSelect={() => openEdit(item)}>
                            <Edit3
                              className="size-3.5"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            自定义角色...
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>

                    {/* 行尾操作：有 UID 时展示快捷刷新按钮 + 更多操作菜单 */}
                    <div className="flex items-center gap-0.5 shrink-0">
                      {item.uid ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          disabled={isSyncing}
                          title="同步 B 站头像与昵称"
                          aria-label={`同步「${item.name}」的 B 站头像与昵称`}
                          onClick={() => void handleSync(item)}
                          className="size-7 text-ink-muted hover:text-ink"
                        >
                          {isSyncing ? (
                            <Loader2
                              className="size-3.5 animate-spin"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          ) : (
                            <RefreshCw
                              className="size-3.5"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          )}
                        </Button>
                      ) : (
                        <span
                          className="hidden @[680px]:inline-block size-7 shrink-0"
                          aria-hidden="true"
                        />
                      )}

                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            disabled={isSyncing}
                            aria-label={`更多操作：${item.name}`}
                            className="size-7 text-ink-muted hover:text-ink"
                          >
                            <MoreHorizontal
                              className="size-4"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onSelect={() => openEdit(item)}>
                            <Edit3
                              className="size-3.5"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            编辑详情
                          </DropdownMenuItem>
                          {item.uid ? (
                            <DropdownMenuItem
                              onSelect={() => void handleSync(item)}
                            >
                              <RefreshCw
                                className="size-3.5"
                                strokeWidth={1.75}
                                aria-hidden="true"
                              />
                              同步 B 站头像与昵称
                            </DropdownMenuItem>
                          ) : null}
                          {profileHref ? (
                            <DropdownMenuItem asChild>
                              <a
                                href={profileHref}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                <ExternalLink
                                  className="size-3.5"
                                  strokeWidth={1.75}
                                  aria-hidden="true"
                                />
                                {item.linkUrl ? "访问主页" : "打开 B 站主页"}
                              </a>
                            </DropdownMenuItem>
                          ) : null}
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            variant="destructive"
                            onSelect={() => setDeleteTarget(item)}
                          >
                            <Trash2
                              className="size-3.5"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            移除贡献者
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* 新增 / 编辑弹窗 */}
      <AdminModal
        open={modalMode !== "closed"}
        onClose={closeModal}
        title={modalMode === "edit" ? "编辑贡献者" : "添加贡献者"}
        subtitle={
          modalMode === "edit"
            ? "修改角色、贡献说明、主页链接或关联 UID。"
            : "贴入 B 站 UID 或空间链接自动拉取头像与昵称，非 B 站贡献者可手动填写。"
        }
        size="md"
        footer={
          <>
            <Button
              variant="ghost"
              size="sm"
              onClick={closeModal}
              disabled={saving}
            >
              取消
            </Button>
            <Button
              type="submit"
              size="sm"
              form="contributor-modal-form"
              disabled={saving}
            >
              {saving ? (
                <Loader2
                  className="size-3.5 animate-spin"
                  aria-hidden="true"
                />
              ) : null}
              {modalMode === "edit"
                ? "保存修改"
                : willAutoFetch
                  ? "拉取并保存"
                  : "确认添加"}
            </Button>
          </>
        }
      >
        <form
          id="contributor-modal-form"
          onSubmit={handleSubmit}
          className="space-y-4"
          noValidate
        >
          {modalMode === "edit" && editingItem ? (
            <div className="pb-3 border-b border-line">
              <BiliUserRow
                user={{
                  name: editingItem.name,
                  uid: editingItem.uid,
                  avatarUrl: editingItem.avatarUrl,
                  linkUrl: editingItem.linkUrl,
                }}
                avatarSize="sm"
                showUid={false}
                meta={
                  editingItem.uid
                    ? `已绑定 UID ${editingItem.uid}`
                    : "手动录入贡献者"
                }
              />
            </div>
          ) : null}

          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="contrib-uid"
                className="block text-xs font-medium text-ink-secondary"
              >
                B 站 UID 或空间链接（选填）
              </label>
              {normalizedUid ? (
                <a
                  href={buildBilibiliSpaceUrl(normalizedUid)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-ink-secondary hover:text-ink hover:underline"
                >
                  打开主页
                  <ExternalLink
                    className="size-3"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                </a>
              ) : null}
            </div>
            <Input
              id="contrib-uid"
              autoFocus={isCreateMode}
              aria-invalid={Boolean(formErrors.uid)}
              placeholder="纯数字 UID 或 https://space.bilibili.com/123456"
              value={form.uid}
              onChange={(e) => {
                setForm((prev) => ({ ...prev, uid: e.target.value }));
                if (formErrors.uid) {
                  setFormErrors((prev) => ({ ...prev, uid: undefined }));
                }
              }}
              className="font-mono"
            />
            {formErrors.uid ? (
              <p className="text-xs text-status-danger">{formErrors.uid}</p>
            ) : trimmedUid ? (
              normalizedUid ? (
                <p className="text-xs font-mono text-status-ok">
                  已识别 UID：{normalizedUid}
                </p>
              ) : (
                <p className="text-xs text-status-danger">
                  无法识别，请输入纯数字 UID 或 B 站空间链接
                </p>
              )
            ) : (
              <p className="text-xs text-ink-muted">
                保存时自动拉取 B 站头像与昵称并生成空间直链。
              </p>
            )}
          </div>

          <div className="space-y-2">
            <div className="space-y-1">
              <label
                htmlFor="contrib-role"
                className="block text-xs font-medium text-ink-secondary"
              >
                贡献角色 *
              </label>
              <Input
                id="contrib-role"
                aria-invalid={Boolean(formErrors.role)}
                placeholder="例如：专栏整理 / 资料提供 / 测试 / 课代表"
                value={form.role}
                onChange={(e) => {
                  setForm((prev) => ({ ...prev, role: e.target.value }));
                  if (formErrors.role) {
                    setFormErrors((prev) => ({ ...prev, role: undefined }));
                  }
                }}
              />
              {formErrors.role ? (
                <p className="text-xs text-status-danger">{formErrors.role}</p>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {siteConfig.contributorRolePresets.map((preset) => {
                const active = form.role.trim() === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      setForm((prev) => ({ ...prev, role: preset }));
                      if (formErrors.role) {
                        setFormErrors((prev) => ({ ...prev, role: undefined }));
                      }
                    }}
                    className={cn(
                      "rounded-md border px-2 py-0.5 text-xs font-medium cursor-pointer transition-colors",
                      active
                        ? "border-accent bg-accent text-accent-ink"
                        : "border-transparent bg-surface-muted/70 text-ink-secondary hover:bg-surface-muted hover:text-ink",
                    )}
                  >
                    {preset}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="contrib-note"
              className="block text-xs font-medium text-ink-secondary"
            >
              贡献说明（选填）
            </label>
            <Input
              id="contrib-note"
              placeholder="例如：原 B 站看剧整理专栏作者 / 提供早期补档线索"
              value={form.contributionNote}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  contributionNote: e.target.value,
                }))
              }
            />
          </div>

          {isCreateMode ? (
            <div>
              <button
                type="button"
                onClick={() => setShowManualFields((prev) => !prev)}
                className="text-xs text-ink-muted hover:text-ink underline-offset-4 hover:underline cursor-pointer"
              >
                {showManualFields
                  ? "收起手动名称与主页链接"
                  : "非 B 站贡献者或拉取失败？手动填写名称与主页"}
              </button>
            </div>
          ) : null}

          {showManualFields || modalMode === "edit" ? (
            <div className="border-t border-line pt-3.5 space-y-3">
              <div className="space-y-1">
                <label
                  htmlFor="contrib-name"
                  className="block text-xs font-medium text-ink-secondary"
                >
                  贡献者名称{modalMode === "edit" ? " *" : "（无 UID 时必填）"}
                </label>
                <Input
                  id="contrib-name"
                  aria-invalid={Boolean(formErrors.name)}
                  placeholder="留空则按上方 UID 自动拉取 B 站昵称"
                  value={form.name}
                  onChange={(e) => {
                    setForm((prev) => ({ ...prev, name: e.target.value }));
                    if (formErrors.name) {
                      setFormErrors((prev) => ({ ...prev, name: undefined }));
                    }
                  }}
                />
                {formErrors.name ? (
                  <p className="text-xs text-status-danger">{formErrors.name}</p>
                ) : null}
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="contrib-link"
                  className="block text-xs font-medium text-ink-secondary"
                >
                  自定义主页链接（选填）
                </label>
                <Input
                  id="contrib-link"
                  type="url"
                  aria-invalid={Boolean(formErrors.linkUrl)}
                  placeholder="https://github.com/..."
                  value={form.linkUrl}
                  onChange={(e) => {
                    setForm((prev) => ({ ...prev, linkUrl: e.target.value }));
                    if (formErrors.linkUrl) {
                      setFormErrors((prev) => ({
                        ...prev,
                        linkUrl: undefined,
                      }));
                    }
                  }}
                  className="font-mono"
                />
                {formErrors.linkUrl ? (
                  <p className="text-xs text-status-danger">
                    {formErrors.linkUrl}
                  </p>
                ) : null}
              </div>
            </div>
          ) : null}
        </form>
      </AdminModal>

      {/* 删除确认弹窗 */}
      <AdminConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="确认删除贡献者记录？"
        description={
          <>
            即将从致谢名单中永久移除「{deleteTarget?.name}
            」，公开关于页将同步隐藏该条目。此操作不可撤销。
          </>
        }
        confirmLabel="确认删除"
        variant="destructive"
        busy={deleting}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
