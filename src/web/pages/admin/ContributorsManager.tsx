import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  AlertCircle,
  Edit3,
  ExternalLink,
  Loader2,
  Plus,
  RefreshCw,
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
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Badge,
  Button,
  Input,
  Skeleton,
  toast,
} from "@/web/components/ui";
import { UploaderAvatar } from "@/web/components/UploaderAvatar";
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

function contributorToForm(item: ContributorDto): ContributorFormState {
  return {
    uid: item.uid ?? "",
    name: item.name,
    role: item.role,
    contributionNote: item.contributionNote ?? "",
    linkUrl: item.linkUrl ?? "",
  };
}

export function ContributorsManager() {
  const [searchInput, setSearchInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");

  const [contributors, setContributors] = useState<ContributorDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // 新建 / 编辑弹窗
  const [modalMode, setModalMode] = useState<"closed" | "create" | "edit">(
    "closed",
  );
  const [editingItem, setEditingItem] = useState<ContributorDto | null>(null);
  const [form, setForm] = useState<ContributorFormState>(EMPTY_FORM);
  const [formErrors, setFormErrors] = useState<ContributorFormErrors>({});
  const [showManualFields, setShowManualFields] = useState(false);
  const [saving, setSaving] = useState(false);

  // 同步 & 删除
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ContributorDto | null>(null);
  const [deleting, setDeleting] = useState(false);

  // 300ms 防抖搜索
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const loadContributors = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setLoadError(null);
    try {
      const items = await listContributors(
        debouncedQuery || undefined,
        controller.signal,
      );
      setContributors(items);
    } catch (err) {
      if (isAbortError(err)) return;
      setLoadError(extractErrorMessage(err));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [debouncedQuery]);

  useEffect(() => {
    void loadContributors();
    return () => {
      abortRef.current?.abort();
    };
  }, [loadContributors]);

  const openCreate = () => {
    setModalMode("create");
    setEditingItem(null);
    setForm(EMPTY_FORM);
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
      setSyncingId(null);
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
      toast.success(`已从感谢名单移除「${target.name}」`);
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5 min-w-0">
      {/* 顶部栏 */}
      <section className="rounded-card border border-line bg-surface p-4 space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-0.5">
            <h2 className="text-sm font-semibold text-ink">贡献者与特别鸣谢</h2>
            <p className="text-xs text-ink-muted">
              名单同步展示于前台关于页；填写 B 站 UID 可自动拉取头像与昵称。
            </p>
          </div>
          <Button
            onClick={openCreate}
            className="shrink-0 self-start sm:self-auto"
          >
            <Plus className="size-4" strokeWidth={1.75} aria-hidden="true" />
            新增贡献者
          </Button>
        </div>

        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-4 text-ink-muted"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <Input
            type="search"
            aria-label="搜索贡献者昵称、UID、角色或说明"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                setDebouncedQuery(searchInput.trim());
              }
            }}
            placeholder="搜索贡献者昵称、B 站 UID、角色或贡献说明..."
            className="pl-9 pr-8"
          />
          {searchInput ? (
            <button
              type="button"
              aria-label="清空搜索词"
              onClick={() => {
                setSearchInput("");
                setDebouncedQuery("");
              }}
              className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex size-6 items-center justify-center rounded-control text-ink-muted hover:text-ink cursor-pointer"
            >
              <X className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </section>

      {/* 列表 */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2 text-xs text-ink-muted px-0.5 tabular-nums">
          <span>
            {loading ? "加载中..." : `共 ${contributors.length} 位贡献者`}
          </span>
          <span>实时同步至 /about</span>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div
                key={idx}
                className="rounded-card border border-line bg-surface p-4 space-y-3"
              >
                <div className="flex items-center gap-3">
                  <Skeleton className="size-11 rounded-pill shrink-0" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-4 w-36" />
                    <Skeleton className="h-3.5 w-24" />
                  </div>
                </div>
                <Skeleton className="h-8 w-full" />
              </div>
            ))}
          </div>
        ) : loadError ? (
          <div className="rounded-card border border-line bg-surface p-8 text-center space-y-3">
            <AlertCircle
              className="mx-auto size-6 text-status-danger"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <p className="text-sm text-ink-secondary">{loadError}</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void loadContributors()}
            >
              <RefreshCw className="size-4" strokeWidth={1.75} aria-hidden="true" />
              重试
            </Button>
          </div>
        ) : contributors.length === 0 ? (
          <div className="rounded-card border border-line bg-surface p-10 text-center space-y-3">
            <p className="text-sm text-ink-secondary">
              {debouncedQuery
                ? "没有匹配当前搜索词的贡献者记录。"
                : "暂无贡献者记录，可点击上方按钮添加。"}
            </p>
            <div>
              {debouncedQuery ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSearchInput("");
                    setDebouncedQuery("");
                  }}
                >
                  清空搜索
                </Button>
              ) : (
                <Button size="sm" onClick={openCreate}>
                  <Plus className="size-4" strokeWidth={1.75} aria-hidden="true" />
                  新增贡献者
                </Button>
              )}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {contributors.map((item) => {
              const isSyncing = syncingId === item.id;
              const profileHref =
                item.linkUrl ||
                (item.uid ? buildBilibiliSpaceUrl(item.uid) : null);

              return (
                <article
                  key={item.id}
                  className="rounded-card border border-line bg-surface p-4 flex flex-col justify-between gap-3.5 min-w-0"
                >
                  <div className="space-y-2.5 min-w-0">
                    <div className="flex items-start gap-3 min-w-0">
                      <UploaderAvatar
                        url={item.avatarUrl}
                        name={item.name}
                        size="md"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <h3 className="text-sm font-semibold text-ink truncate">
                            {item.name}
                          </h3>
                          <Badge className="shrink-0">{item.role}</Badge>
                        </div>
                        {item.uid ? (
                          <p className="text-xs font-mono tabular-nums text-ink-muted">
                            UID {item.uid}
                          </p>
                        ) : null}
                      </div>
                    </div>

                    {item.contributionNote ? (
                      <p className="text-xs text-ink-secondary leading-relaxed">
                        {item.contributionNote}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-line">
                    <div>
                      {profileHref ? (
                        <Button variant="ghost" size="sm" asChild>
                          <a
                            href={profileHref}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            {item.linkUrl ? "访问主页" : "B 站主页"}
                            <ExternalLink
                              className="size-3.5"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          </a>
                        </Button>
                      ) : null}
                    </div>

                    <div className="flex items-center gap-1">
                      {item.uid ? (
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={isSyncing}
                          onClick={() => void handleSync(item)}
                        >
                          {isSyncing ? (
                            <Loader2
                              className="size-3.5 animate-spin"
                              aria-hidden="true"
                            />
                          ) : (
                            <RefreshCw
                              className="size-3.5"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          )}
                          同步
                        </Button>
                      ) : null}

                      <Button
                        variant="outline"
                        size="sm"
                        disabled={isSyncing}
                        onClick={() => openEdit(item)}
                      >
                        <Edit3
                          className="size-3.5"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        编辑
                      </Button>

                      <Button
                        variant="ghost"
                        size="icon"
                        disabled={isSyncing}
                        onClick={() => setDeleteTarget(item)}
                        aria-label={`删除贡献者 ${item.name}`}
                        className="size-8 text-status-danger hover:text-status-danger"
                      >
                        <Trash2
                          className="size-4"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      </Button>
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
        title={modalMode === "edit" ? "编辑贡献者" : "新增贡献者"}
        subtitle={
          modalMode === "edit"
            ? "修改角色、贡献说明、主页链接或关联 UID。"
            : "贴入 B 站 UID 或空间链接自动拉取头像与昵称，非 B 站贡献者可手动填写。"
        }
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={closeModal} disabled={saving}>
              取消
            </Button>
            <Button
              type="submit"
              form="contributor-modal-form"
              disabled={saving}
            >
              {saving ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : null}
              {modalMode === "edit"
                ? "保存修改"
                : willAutoFetch
                  ? "拉取并保存"
                  : "确认新增"}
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
            <div className="flex items-center gap-3 pb-3 border-b border-line">
              <UploaderAvatar
                url={editingItem.avatarUrl}
                name={editingItem.name}
                size="sm"
              />
              <div className="min-w-0 text-xs">
                <p className="font-medium text-ink truncate">
                  {editingItem.name}
                </p>
                <p className="text-ink-muted">
                  {editingItem.uid
                    ? `已绑定 UID ${editingItem.uid}`
                    : "手动录入贡献者"}
                </p>
              </div>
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
                  className="inline-flex items-center gap-1 text-xs text-accent hover:underline"
                >
                  打开主页
                  <ExternalLink className="size-3" strokeWidth={1.75} />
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
                      "rounded-pill border px-2.5 py-0.5 text-xs font-medium cursor-pointer transition-colors",
                      active
                        ? "border-line-accent bg-accent-soft text-accent"
                        : "border-line bg-surface text-ink-secondary hover:border-line-strong hover:text-ink",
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
              <Button
                variant="link"
                size="sm"
                onClick={() => setShowManualFields((prev) => !prev)}
                className="text-xs text-ink-muted hover:text-accent"
              >
                {showManualFields
                  ? "收起手动名称与主页链接"
                  : "非 B 站贡献者或拉取失败？手动填写名称与主页"}
              </Button>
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
                      setFormErrors((prev) => ({ ...prev, linkUrl: undefined }));
                    }
                  }}
                  className="font-mono text-xs"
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

      {/* 删除确认 AlertDialog */}
      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认删除贡献者记录？</AlertDialogTitle>
            <AlertDialogDescription>
              即将从致谢名单中永久移除「{deleteTarget?.name}
              」，公开关于页将同步隐藏该条目。此操作不可撤销。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={deleting}
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmDelete();
              }}
            >
              {deleting ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : null}
              确认删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
