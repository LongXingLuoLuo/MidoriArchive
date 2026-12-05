import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  ChevronDown,
  CircleHelp,
  Eye,
  HeartHandshake,
  Info,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Trash2,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import { Link } from "react-router";
import { DEFAULT_ABOUT_PAGE_CONFIG } from "@/config/site.config";
import { normalizeBilibiliUid } from "@/shared/bilibili";
import type {
  AboutFaqItem,
  AboutOpenDataCreditItem,
  AboutPageConfig,
  ContributorDto,
  PublicAboutDto,
  TrackedUpDto,
} from "@/shared/types";
import {
  getAboutPageSettings,
  listContributors,
  listTrackedUps,
  lookupBilibiliUser,
  resetAboutPageSettings,
  saveAboutPageSettings,
} from "@/web/api/admin";
import { FALLBACK_PUBLIC_ABOUT, fetchPublicAbout } from "@/web/api/public";
import {
  AboutImageField,
  AboutRichTextField,
  AdminConfirmDialog,
  AdminPageHeader,
  AdminStateView,
  isValidAboutImageUrl,
  type AboutMentionCandidate,
} from "@/web/components/admin";
import {
  AboutOverviewView,
  CreditsOverviewView,
  FaqOverviewView,
  buildAboutMentionDirectory,
  type AboutSectionTab,
} from "@/web/components/domain";
import {
  Badge,
  Button,
  Input,
  Skeleton,
  Switch,
  toast,
} from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import {
  TRACKED_UP_ROLE_META,
  extractErrorMessage,
  formatBeijingDateTime,
  isAbortError,
} from "@/web/pages/admin/adminUtils";

const EDITOR_TABS: ReadonlyArray<{
  id: AboutSectionTab;
  label: string;
  path: string;
  icon: LucideIcon;
}> = [
  { id: "about", label: "关于本站", path: "/about", icon: Info },
  { id: "credits", label: "致谢名单", path: "/credits", icon: HeartHandshake },
  { id: "faq", label: "FAQ 与声明", path: "/faq", icon: CircleHelp },
];

function createItemId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function isValidExternalHttpUrl(raw: string): boolean {
  const v = raw.trim();
  if (!v) return true;
  return /^https?:\/\/[^/\s]+(?:[/?#]|$)/i.test(v);
}

function moveArrayItem<T>(list: readonly T[], index: number, delta: -1 | 1): T[] {
  const nextIndex = index + delta;
  if (nextIndex < 0 || nextIndex >= list.length) return [...list];
  const copy = [...list];
  const [moved] = copy.splice(index, 1);
  copy.splice(nextIndex, 0, moved);
  return copy;
}

export function AboutEditorManager() {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const [savedConfig, setSavedConfig] = useState<AboutPageConfig>(() =>
    structuredClone(DEFAULT_ABOUT_PAGE_CONFIG),
  );
  const [draft, setDraft] = useState<AboutPageConfig>(() =>
    structuredClone(DEFAULT_ABOUT_PAGE_CONFIG),
  );
  const [customized, setCustomized] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);

  const [publicData, setPublicData] = useState<PublicAboutDto>(FALLBACK_PUBLIC_ABOUT);
  const [trackedUps, setTrackedUps] = useState<TrackedUpDto[]>([]);
  const [contributors, setContributors] = useState<ContributorDto[]>([]);

  const [activeTab, setActiveTab] = useState<AboutSectionTab>("about");
  const [mobilePane, setMobilePane] = useState<"edit" | "preview">("edit");

  const [saving, setSaving] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [syncingAvatar, setSyncingAvatar] = useState(false);

  const draftRef = useRef(draft);
  draftRef.current = draft;
  const mutatingRef = useRef(false);

  // Add principle input
  const [newPrinciple, setNewPrinciple] = useState("");
  // Expanded FAQ item ids in editor
  const [expandedFaqIds, setExpandedFaqIds] = useState<string[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError(null);

    Promise.all([
      getAboutPageSettings(),
      fetchPublicAbout(controller.signal).catch(() => FALLBACK_PUBLIC_ABOUT),
      listTrackedUps(undefined, controller.signal).catch(() => [] as TrackedUpDto[]),
      listContributors(undefined, controller.signal).catch(() => [] as ContributorDto[]),
    ])
      .then(([settingsRes, aboutRes, upsRes, contribRes]) => {
        if (controller.signal.aborted) return;
        setSavedConfig(structuredClone(settingsRes.config));
        setDraft(structuredClone(settingsRes.config));
        setCustomized(settingsRes.customized);
        setUpdatedAt(settingsRes.updatedAt);
        setPublicData(aboutRes);
        setTrackedUps(upsRes);
        setContributors(contribRes);
        setExpandedFaqIds(
          settingsRes.config.faqs[0]?.id ? [settingsRes.config.faqs[0].id] : [],
        );
      })
      .catch((err: unknown) => {
        if (isAbortError(err)) return;
        setLoadError(extractErrorMessage(err));
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [reloadTick]);

  const isDirty = useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(savedConfig),
    [draft, savedConfig],
  );

  useEffect(() => {
    if (!isDirty) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isDirty]);

  const mentionMembers = useMemo<AboutMentionCandidate[]>(() => {
    const list: AboutMentionCandidate[] = [];
    const seen = new Set<string>();
    const pushMember = (item: AboutMentionCandidate) => {
      const name = item.name.trim();
      if (!name) return;
      const uid = item.uid?.trim() || null;
      const key = `${name}::${uid ?? ""}`;
      if (seen.has(key)) return;
      seen.add(key);
      list.push({ ...item, name, uid });
    };

    if (draft.streamerName.trim()) {
      pushMember({
        name: draft.streamerName,
        uid: normalizeBilibiliUid(draft.streamerUid) ?? (draft.streamerUid.trim() || null),
        avatarUrl: draft.streamerAvatarUrl,
        roleLabel: "主播",
      });
    }
    for (const up of trackedUps) {
      pushMember({
        name: up.name,
        uid: up.uid,
        avatarUrl: up.avatarUrl,
        roleLabel: TRACKED_UP_ROLE_META[up.role].label,
      });
    }
    for (const c of contributors) {
      pushMember({
        name: c.name,
        uid: c.uid,
        avatarUrl: c.avatarUrl,
        roleLabel: c.role,
        linkUrl: c.linkUrl,
      });
    }
    return list;
  }, [draft.streamerName, draft.streamerUid, draft.streamerAvatarUrl, trackedUps, contributors]);

  const previewData = useMemo<PublicAboutDto>(
    () => ({
      ...publicData,
      config: draft,
      site: {
        ...publicData.site,
        name: draft.pageTitle.trim() || publicData.site.name,
        subtitle: draft.pageSubtitle.trim() || publicData.site.subtitle,
        streamerName: draft.streamerName.trim() || publicData.site.streamerName,
        disclaimer: draft.disclaimer.trim() || publicData.site.disclaimer,
        license: draft.license.trim() || publicData.site.license,
        purpose: draft.introBody,
        principles: draft.principles,
      },
    }),
    [publicData, draft],
  );

  const previewDirectory = useMemo(() => {
    const fromPublic = buildAboutMentionDirectory(previewData);
    const fromAdmin = mentionMembers.map((m) => ({
      name: m.name,
      uid: m.uid ?? null,
      linkUrl: m.linkUrl ?? null,
    }));
    const seen = new Set(fromPublic.map((x) => `${x.name}::${x.uid ?? ""}`));
    const merged = [...fromPublic];
    for (const entry of fromAdmin) {
      const key = `${entry.name}::${entry.uid ?? ""}`;
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(entry);
      }
    }
    return merged;
  }, [previewData, mentionMembers]);

  const updateDraft = useCallback(
    <K extends keyof AboutPageConfig>(key: K, value: AboutPageConfig[K]) => {
      setDraft((prev) => ({ ...prev, [key]: value }));
    },
    [],
  );

  const handleSyncStreamerAvatar = async () => {
    if (syncingAvatar) return;
    const uidInput = draft.streamerUid.trim();
    if (!normalizeBilibiliUid(uidInput)) {
      toast.error("请先填写有效的主播 B 站 UID 或空间主页链接");
      return;
    }
    setSyncingAvatar(true);
    try {
      const res = await lookupBilibiliUser(uidInput);
      setDraft((prev) => ({
        ...prev,
        streamerUid: res.item.uid,
        streamerName: prev.streamerName.trim() ? prev.streamerName : res.item.name,
        streamerAvatarUrl: res.item.avatarUrl,
      }));
      toast.success(
        res.item.avatarUrl
          ? `已同步 ${res.item.name} 的 B 站头像`
          : `已查询到 ${res.item.name}，但暂未返回头像地址`,
      );
    } catch (err: unknown) {
      toast.error(extractErrorMessage(err));
    } finally {
      setSyncingAvatar(false);
    }
  };

  const handleAddPrinciple = () => {
    const trimmed = newPrinciple.trim();
    if (!trimmed) return;
    if (draft.principles.length >= 50) {
      toast.error("运行原则最多支持 50 条");
      return;
    }
    updateDraft("principles", [...draft.principles, trimmed]);
    setNewPrinciple("");
  };

  const handlePrincipleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" && !event.nativeEvent.isComposing) {
      event.preventDefault();
      handleAddPrinciple();
    }
  };

  const handleAddCredit = () => {
    if (draft.openDataCredits.length >= 100) {
      toast.error("开放数据来源最多支持 100 条");
      return;
    }
    const newItem: AboutOpenDataCreditItem = {
      id: createItemId("credit"),
      name: "",
      url: "",
      desc: "",
    };
    updateDraft("openDataCredits", [newItem, ...draft.openDataCredits]);
  };

  const updateCredit = (
    index: number,
    patch: Partial<AboutOpenDataCreditItem>,
  ) => {
    updateDraft(
      "openDataCredits",
      draft.openDataCredits.map((item, i) =>
        i === index ? { ...item, ...patch } : item,
      ),
    );
  };

  const handleAddFaq = () => {
    if (draft.faqs.length >= 100) {
      toast.error("常见问题最多支持 100 条");
      return;
    }
    const id = createItemId("faq");
    const newItem: AboutFaqItem = { id, question: "", answer: "" };
    updateDraft("faqs", [newItem, ...draft.faqs]);
    setExpandedFaqIds((prev) => (prev.includes(id) ? prev : [id, ...prev]));
  };

  const updateFaq = (index: number, patch: Partial<AboutFaqItem>) => {
    updateDraft(
      "faqs",
      draft.faqs.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    );
  };

  const toggleFaqEditor = (id: string) => {
    setExpandedFaqIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleDiscard = () => {
    if (mutatingRef.current || saving || resetting) return;
    setDraft(structuredClone(savedConfig));
    toast.info("已放弃未保存更改");
  };

  const validateBeforeSave = (): boolean => {
    if (!isValidAboutImageUrl(draft.heroImageUrl)) {
      setActiveTab("about");
      setMobilePane("edit");
      toast.error("顶部配图地址格式无效，请使用 https:// 链接或重新上传");
      return false;
    }
    if (!isValidAboutImageUrl(draft.streamerAvatarUrl)) {
      setActiveTab("about");
      setMobilePane("edit");
      toast.error("主播头像地址格式无效，请使用 https:// 链接或重新上传");
      return false;
    }
    for (const credit of draft.openDataCredits) {
      if (!isValidExternalHttpUrl(credit.url)) {
        setActiveTab("credits");
        setMobilePane("edit");
        toast.error(
          `开放数据「${credit.name.trim() || "未命名"}」的链接需以 http:// 或 https:// 开头`,
        );
        return false;
      }
    }
    if (!isValidExternalHttpUrl(draft.repositoryUrl)) {
      setActiveTab("faq");
      setMobilePane("edit");
      toast.error("开源仓库地址需以 http:// 或 https:// 开头");
      return false;
    }
    return true;
  };

  const handleSave = async () => {
    if (mutatingRef.current || saving || resetting || !isDirty) return;
    if (!validateBeforeSave()) return;
    const submittedDraftSnapshot = structuredClone(draft);
    const payload: AboutPageConfig = {
      ...submittedDraftSnapshot,
      principles: submittedDraftSnapshot.principles
        .map((p) => p.trim())
        .filter(Boolean),
    };
    mutatingRef.current = true;
    setSaving(true);
    try {
      const res = await saveAboutPageSettings(payload);
      const nextSaved = structuredClone(res.config);
      const changedDuringSave =
        JSON.stringify(draftRef.current) !==
        JSON.stringify(submittedDraftSnapshot);
      setSavedConfig(nextSaved);
      setDraft((currentDraft) =>
        JSON.stringify(currentDraft) === JSON.stringify(submittedDraftSnapshot)
          ? structuredClone(nextSaved)
          : currentDraft,
      );
      setCustomized(res.customized);
      setUpdatedAt(res.updatedAt);
      toast.success(
        changedDuringSave
          ? "已保存提交时的配置；保存期间的新修改已保留"
          : "关于页配置已保存",
      );
    } catch (err: unknown) {
      toast.error(extractErrorMessage(err));
    } finally {
      mutatingRef.current = false;
      setSaving(false);
    }
  };

  const handleResetConfirm = async () => {
    if (mutatingRef.current || resetting || saving) return;
    mutatingRef.current = true;
    setResetting(true);
    try {
      const res = await resetAboutPageSettings();
      const nextSaved = structuredClone(res.config);
      setSavedConfig(nextSaved);
      setDraft(structuredClone(nextSaved));
      setCustomized(res.customized);
      setUpdatedAt(res.updatedAt);
      setExpandedFaqIds(nextSaved.faqs[0]?.id ? [nextSaved.faqs[0].id] : []);
      setResetOpen(false);
      toast.success("已恢复为系统默认文案与配置");
    } catch (err: unknown) {
      toast.error(extractErrorMessage(err));
    } finally {
      mutatingRef.current = false;
      setResetting(false);
    }
  };

  const activeTabMeta =
    EDITOR_TABS.find((t) => t.id === activeTab) ?? EDITOR_TABS[0];

  if (loading) {
    return (
      <div className="space-y-5" aria-busy="true">
        <div className="flex items-center justify-between gap-3">
          <Skeleton className="h-7 w-44" />
          <div className="flex items-center gap-2">
            <Skeleton className="h-8 w-24" />
            <Skeleton className="h-8 w-24" />
          </div>
        </div>
        <Skeleton className="h-9 w-72 rounded-control" />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <Skeleton className="h-96 w-full rounded-card" />
          <Skeleton className="h-96 w-full rounded-card" />
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <AdminStateView
        variant="error"
        title="无法加载关于页配置"
        message={loadError}
        onRetry={() => setReloadTick((n) => n + 1)}
      />
    );
  }

  return (
    <div className="space-y-5 min-w-0">
      <AdminPageHeader
        title="关于页编辑器"
        titleIndicator={
          <div className="flex items-center gap-1.5">
            <Badge variant={customized ? "accent" : "outline"}>
              {customized ? "已自定义" : "默认配置"}
            </Badge>
            {isDirty ? <Badge variant="warn">未保存更改</Badge> : null}
          </div>
        }
        description={
          updatedAt
            ? `独立维护 /about、/credits 与 /faq 页面内容；最近保存于 ${formatBeijingDateTime(updatedAt)}。`
            : "独立维护 /about、/credits 与 /faq 页面内容，支持富文本加粗、站内外链与 @ 提及。"
        }
        actions={
          <>
            <Button variant="outline" size="sm" asChild>
              <Link
                to={activeTabMeta.path}
                target="_blank"
                rel="noopener noreferrer"
              >
                <span>查看前台</span>
                <ArrowUpRight className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
              </Link>
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={saving || resetting || (!customized && !isDirty)}
              onClick={() => {
                if (mutatingRef.current || saving || resetting) return;
                setResetOpen(true);
              }}
            >
              <RotateCcw className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>恢复默认</span>
            </Button>

            {isDirty ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={saving || resetting}
                onClick={handleDiscard}
              >
                <Undo2 className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>放弃更改</span>
              </Button>
            ) : null}

            <Button
              type="button"
              size="sm"
              disabled={!isDirty || saving || resetting}
              aria-busy={saving || undefined}
              onClick={() => void handleSave()}
            >
              {saving ? (
                <Loader2 className="size-3.5 animate-spin" strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <Save className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
              )}
              <span>{saving ? "保存中…" : "保存配置"}</span>
            </Button>
          </>
        }
        filters={
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div
              role="tablist"
              aria-label="编辑页面分组"
              className="inline-flex flex-wrap items-center gap-0.5 rounded-control border border-line bg-surface-muted/70 p-0.5"
            >
              {EDITOR_TABS.map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveTab(tab.id)}
                    className={cn(
                      "inline-flex items-center gap-1.5 h-7 px-3 rounded-sm text-xs font-medium whitespace-nowrap cursor-pointer transition-colors duration-150 ui-focus-ring",
                      active
                        ? "bg-surface text-ink shadow-card"
                        : "text-ink-secondary hover:text-ink",
                    )}
                  >
                    <Icon className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <div
              role="group"
              aria-label="窄屏视图切换"
              className="inline-flex lg:hidden items-center gap-0.5 rounded-control border border-line bg-surface-muted/70 p-0.5"
            >
              <button
                type="button"
                aria-pressed={mobilePane === "edit"}
                onClick={() => setMobilePane("edit")}
                className={cn(
                  "inline-flex items-center gap-1.5 h-7 px-2.5 rounded-sm text-xs font-medium cursor-pointer transition-colors duration-150 ui-focus-ring",
                  mobilePane === "edit"
                    ? "bg-surface text-ink shadow-card"
                    : "text-ink-secondary hover:text-ink",
                )}
              >
                <Pencil className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>编辑</span>
              </button>
              <button
                type="button"
                aria-pressed={mobilePane === "preview"}
                onClick={() => setMobilePane("preview")}
                className={cn(
                  "inline-flex items-center gap-1.5 h-7 px-2.5 rounded-sm text-xs font-medium cursor-pointer transition-colors duration-150 ui-focus-ring",
                  mobilePane === "preview"
                    ? "bg-surface text-ink shadow-card"
                    : "text-ink-secondary hover:text-ink",
                )}
              >
                <Eye className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>预览</span>
              </button>
            </div>
          </div>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.02fr)_minmax(0,1fr)] gap-6 items-start">
        {/* 左栏：编辑表单 */}
        <div
          className={cn(
            "space-y-5 min-w-0",
            mobilePane === "preview" && "hidden lg:block",
          )}
        >
          {activeTab === "about" ? (
            <>
              <section className="rounded-card border border-line bg-surface p-4 sm:p-5 space-y-4">
                <h2 className="text-sm font-semibold text-ink">顶部配图与页头</h2>

                <AboutImageField
                  label="顶部配图（可选）"
                  description="建议宽幅横图"
                  value={draft.heroImageUrl}
                  onChange={(next) => updateDraft("heroImageUrl", next)}
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="about-editor-page-title"
                      className="text-xs font-medium text-ink-secondary"
                    >
                      页面标题
                    </label>
                    <Input
                      id="about-editor-page-title"
                      value={draft.pageTitle}
                      maxLength={500}
                      onChange={(e) => updateDraft("pageTitle", e.target.value)}
                      placeholder="MidoriArchive"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="about-editor-page-subtitle"
                      className="text-xs font-medium text-ink-secondary"
                    >
                      页面副标题
                    </label>
                    <Input
                      id="about-editor-page-subtitle"
                      value={draft.pageSubtitle}
                      maxLength={500}
                      onChange={(e) => updateDraft("pageSubtitle", e.target.value)}
                      placeholder="非官方直播档案站"
                    />
                  </div>
                </div>
              </section>

              <section className="rounded-card border border-line bg-surface p-4 sm:p-5 space-y-4">
                <h2 className="text-sm font-semibold text-ink">主播信息条</h2>

                <AboutImageField
                  label="主播头像（可选）"
                  aspect="avatar"
                  avatarName={draft.streamerName || "主播"}
                  value={draft.streamerAvatarUrl}
                  onChange={(next) => updateDraft("streamerAvatarUrl", next)}
                  extraAction={
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={syncingAvatar}
                      onClick={() => void handleSyncStreamerAvatar()}
                    >
                      {syncingAvatar ? (
                        <Loader2 className="size-3.5 animate-spin" strokeWidth={1.75} aria-hidden="true" />
                      ) : (
                        <RefreshCw className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                      )}
                      <span>从 B 站同步头像</span>
                    </Button>
                  }
                />

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="about-editor-streamer-name"
                      className="text-xs font-medium text-ink-secondary"
                    >
                      主播昵称
                    </label>
                    <Input
                      id="about-editor-streamer-name"
                      value={draft.streamerName}
                      maxLength={500}
                      onChange={(e) => updateDraft("streamerName", e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="about-editor-streamer-uid"
                      className="text-xs font-medium text-ink-secondary"
                    >
                      B 站 UID
                    </label>
                    <Input
                      id="about-editor-streamer-uid"
                      value={draft.streamerUid}
                      maxLength={500}
                      className="font-mono"
                      onChange={(e) => updateDraft("streamerUid", e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="about-editor-streamer-room"
                      className="text-xs font-medium text-ink-secondary"
                    >
                      直播间房间号
                    </label>
                    <Input
                      id="about-editor-streamer-room"
                      value={draft.streamerRoomId}
                      maxLength={500}
                      className="font-mono"
                      onChange={(e) => updateDraft("streamerRoomId", e.target.value)}
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 pt-2 border-t border-line">
                  <div className="space-y-0.5 min-w-0">
                    <p className="text-xs font-medium text-ink">
                      展示站点数据概览
                    </p>
                    <p className="text-[11px] text-ink-muted">
                      在前台 /about 展示影视、游戏、场次与录播切片实时统计。
                    </p>
                  </div>
                  <Switch
                    aria-label="展示站点数据概览"
                    checked={draft.showStats}
                    onCheckedChange={(checked) => updateDraft("showStats", checked)}
                  />
                </div>
              </section>

              <section className="rounded-card border border-line bg-surface p-4 sm:p-5 space-y-4">
                <h2 className="text-sm font-semibold text-ink">项目初衷与运行原则</h2>

                <AboutRichTextField
                  label="项目初衷与导语"
                  rows={4}
                  value={draft.introBody}
                  members={mentionMembers}
                  onChange={(next) => updateDraft("introBody", next)}
                  hint="支持 **加粗**、[链接](地址)、BV 号自动识别与 @ 提及。"
                />

                <div className="space-y-2.5 pt-2 border-t border-line">
                  <label
                    htmlFor="about-editor-new-principle"
                    className="text-xs font-medium text-ink-secondary"
                  >
                    运行原则清单
                  </label>

                  <div className="flex items-center gap-2">
                    <Input
                      id="about-editor-new-principle"
                      value={newPrinciple}
                      maxLength={500}
                      onChange={(e) => setNewPrinciple(e.target.value)}
                      onKeyDown={handlePrincipleKeyDown}
                      placeholder="输入一条新的运行原则，按回车添加"
                      className="h-8 text-xs"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={!newPrinciple.trim()}
                      onClick={handleAddPrinciple}
                    >
                      <Plus className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                      <span>添加</span>
                    </Button>
                  </div>

                  {draft.principles.length === 0 ? (
                    <p className="text-xs text-ink-muted py-1">暂无运行原则条目。</p>
                  ) : (
                    <ul className="space-y-2">
                      {draft.principles.map((item, idx) => (
                        <li key={idx} className="flex items-center gap-1.5">
                          <Input
                            value={item}
                            maxLength={500}
                            aria-label={`运行原则第 ${idx + 1} 条`}
                            onChange={(e) =>
                              updateDraft(
                                "principles",
                                draft.principles.map((p, i) =>
                                  i === idx ? e.target.value : p,
                                ),
                              )
                            }
                            className="h-8 text-xs"
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="size-8 shrink-0"
                            disabled={idx === 0}
                            aria-label="上移"
                            onClick={() =>
                              updateDraft(
                                "principles",
                                moveArrayItem(draft.principles, idx, -1),
                              )
                            }
                          >
                            <ArrowUp className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="size-8 shrink-0"
                            disabled={idx === draft.principles.length - 1}
                            aria-label="下移"
                            onClick={() =>
                              updateDraft(
                                "principles",
                                moveArrayItem(draft.principles, idx, 1),
                              )
                            }
                          >
                            <ArrowDown className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="size-8 shrink-0 text-ink-muted hover:text-status-danger"
                            aria-label="删除此原则"
                            onClick={() =>
                              updateDraft(
                                "principles",
                                draft.principles.filter((_, i) => i !== idx),
                              )
                            }
                          >
                            <Trash2 className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </section>
            </>
          ) : null}

          {activeTab === "credits" ? (
            <>
              <section className="rounded-card border border-line bg-surface p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-ink">致谢导语文案</h2>
                  <div className="flex items-center gap-2 text-xs">
                    <Link
                      to="/admin/tracked-ups"
                      className="text-ink-secondary hover:text-ink underline underline-offset-4"
                    >
                      管理跟踪 UP
                    </Link>
                    <span className="text-line-strong" aria-hidden="true">·</span>
                    <Link
                      to="/admin/contributors"
                      className="text-ink-secondary hover:text-ink underline underline-offset-4"
                    >
                      管理贡献者
                    </Link>
                  </div>
                </div>

                <AboutRichTextField
                  label="录播员与切片同好导语"
                  rows={3}
                  value={draft.creditsIntro}
                  members={mentionMembers}
                  onChange={(next) => updateDraft("creditsIntro", next)}
                />

                <AboutRichTextField
                  label="贡献者与特别鸣谢导语"
                  rows={3}
                  value={draft.contributorsIntro}
                  members={mentionMembers}
                  onChange={(next) => updateDraft("contributorsIntro", next)}
                />
              </section>

              <section className="rounded-card border border-line bg-surface p-4 sm:p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-ink">开放数据来源鸣谢</h2>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleAddCredit}
                  >
                    <Plus className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                    <span>添加来源</span>
                  </Button>
                </div>

                {draft.openDataCredits.length === 0 ? (
                  <p className="text-xs text-ink-muted py-1">
                    暂无开放数据来源条目，点击右上角添加。
                  </p>
                ) : (
                  <div className="space-y-3">
                    {draft.openDataCredits.map((credit, idx) => {
                      const urlValid = isValidExternalHttpUrl(credit.url);
                      return (
                        <div
                          key={credit.id}
                          className="rounded-control border border-line bg-surface-muted/40 p-3 space-y-2.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium text-ink truncate">
                              {credit.name.trim() || `来源 #${idx + 1}`}
                            </span>
                            <div className="flex items-center gap-1 shrink-0">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="size-7"
                                disabled={idx === 0}
                                aria-label="上移"
                                onClick={() =>
                                  updateDraft(
                                    "openDataCredits",
                                    moveArrayItem(draft.openDataCredits, idx, -1),
                                  )
                                }
                              >
                                <ArrowUp className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="size-7"
                                disabled={idx === draft.openDataCredits.length - 1}
                                aria-label="下移"
                                onClick={() =>
                                  updateDraft(
                                    "openDataCredits",
                                    moveArrayItem(draft.openDataCredits, idx, 1),
                                  )
                                }
                              >
                                <ArrowDown className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="size-7 text-ink-muted hover:text-status-danger"
                                aria-label="删除来源"
                                onClick={() =>
                                  updateDraft(
                                    "openDataCredits",
                                    draft.openDataCredits.filter((_, i) => i !== idx),
                                  )
                                }
                              >
                                <Trash2 className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                              </Button>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <Input
                              value={credit.name}
                              maxLength={500}
                              aria-label="来源名称"
                              placeholder="名称（如 TMDB）"
                              onChange={(e) =>
                                updateCredit(idx, { name: e.target.value })
                              }
                              className="h-8 text-xs"
                            />
                            <Input
                              value={credit.url}
                              maxLength={2048}
                              aria-label="来源网址"
                              aria-invalid={!urlValid || undefined}
                              placeholder="https://...（可留空）"
                              onChange={(e) =>
                                updateCredit(idx, { url: e.target.value })
                              }
                              className="h-8 text-xs font-mono"
                            />
                          </div>
                          {!urlValid ? (
                            <p className="text-xs text-status-danger">
                              链接地址需以 http:// 或 https:// 开头。
                            </p>
                          ) : null}
                          <Input
                            value={credit.desc}
                            maxLength={10000}
                            aria-label="来源说明"
                            placeholder="说明用途"
                            onChange={(e) =>
                              updateCredit(idx, { desc: e.target.value })
                            }
                            className="h-8 text-xs"
                          />
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="pt-2 border-t border-line">
                  <AboutRichTextField
                    label="开放数据版权脚注"
                    rows={2}
                    value={draft.openDataFootnote}
                    members={mentionMembers}
                    onChange={(next) => updateDraft("openDataFootnote", next)}
                  />
                </div>
              </section>
            </>
          ) : null}

          {activeTab === "faq" ? (
            <>
              <section className="rounded-card border border-line bg-surface p-4 sm:p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-ink">常见问题 FAQ</h2>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleAddFaq}
                  >
                    <Plus className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                    <span>添加问答</span>
                  </Button>
                </div>

                <AboutRichTextField
                  label="FAQ 页导语"
                  rows={2}
                  value={draft.faqIntro}
                  members={mentionMembers}
                  onChange={(next) => updateDraft("faqIntro", next)}
                />

                {draft.faqs.length === 0 ? (
                  <p className="text-xs text-ink-muted py-1">
                    暂无问答条目，点击右上角添加。
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {draft.faqs.map((faq, idx) => {
                      const isExpanded = expandedFaqIds.includes(faq.id);
                      return (
                        <div
                          key={faq.id}
                          className="rounded-control border border-line bg-surface-muted/40 overflow-hidden"
                        >
                          <div className="flex items-center justify-between gap-2 px-3 py-2">
                            <button
                              type="button"
                              aria-expanded={isExpanded}
                              onClick={() => toggleFaqEditor(faq.id)}
                              className="flex-1 flex items-center gap-2 min-w-0 text-left cursor-pointer ui-focus-ring rounded-xs py-0.5"
                            >
                              <ChevronDown
                                className={cn(
                                  "size-3.5 shrink-0 text-ink-muted transition-transform duration-150",
                                  isExpanded && "rotate-180",
                                )}
                                strokeWidth={1.75}
                                aria-hidden="true"
                              />
                              <span className="text-xs font-medium text-ink truncate">
                                {faq.question.trim() || `问答 #${idx + 1}`}
                              </span>
                            </button>

                            <div className="flex items-center gap-1 shrink-0">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="size-7"
                                disabled={idx === 0}
                                aria-label="上移"
                                onClick={() =>
                                  updateDraft(
                                    "faqs",
                                    moveArrayItem(draft.faqs, idx, -1),
                                  )
                                }
                              >
                                <ArrowUp className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="size-7"
                                disabled={idx === draft.faqs.length - 1}
                                aria-label="下移"
                                onClick={() =>
                                  updateDraft(
                                    "faqs",
                                    moveArrayItem(draft.faqs, idx, 1),
                                  )
                                }
                              >
                                <ArrowDown className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="size-7 text-ink-muted hover:text-status-danger"
                                aria-label="删除问答"
                                onClick={() =>
                                  updateDraft(
                                    "faqs",
                                    draft.faqs.filter((_, i) => i !== idx),
                                  )
                                }
                              >
                                <Trash2 className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                              </Button>
                            </div>
                          </div>

                          {isExpanded ? (
                            <div className="px-3 pb-3 pt-1 border-t border-line space-y-2.5 bg-surface">
                              <div className="space-y-1">
                                <label
                                  htmlFor={`faq-q-${faq.id}`}
                                  className="text-[11px] font-medium text-ink-secondary"
                                >
                                  问题标题
                                </label>
                                <Input
                                  id={`faq-q-${faq.id}`}
                                  value={faq.question}
                                  maxLength={500}
                                  onChange={(e) =>
                                    updateFaq(idx, { question: e.target.value })
                                  }
                                  placeholder="例如：这是什么网站？"
                                  className="h-8 text-xs"
                                />
                              </div>

                              <AboutRichTextField
                                id={`faq-a-${faq.id}`}
                                label="解答正文"
                                rows={3}
                                value={faq.answer}
                                members={mentionMembers}
                                onChange={(next) => updateFaq(idx, { answer: next })}
                              />
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              <section className="rounded-card border border-line bg-surface p-4 sm:p-5 space-y-4">
                <h2 className="text-sm font-semibold text-ink">
                  UP 主意愿与移除说明（Opt-out）
                </h2>

                <div className="space-y-1.5">
                  <label
                    htmlFor="about-editor-optout-title"
                    className="text-xs font-medium text-ink-secondary"
                  >
                    区块标题
                  </label>
                  <Input
                    id="about-editor-optout-title"
                    value={draft.optOutTitle}
                    maxLength={500}
                    onChange={(e) => updateDraft("optOutTitle", e.target.value)}
                  />
                </div>

                <AboutRichTextField
                  label="总说明文案"
                  rows={2}
                  value={draft.optOutNotice}
                  members={mentionMembers}
                  onChange={(next) => updateDraft("optOutNotice", next)}
                />

                <div className="space-y-3 pt-2 border-t border-line">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="about-editor-optout-hide-title"
                      className="text-xs font-medium text-ink-secondary"
                    >
                      仅隐藏致谢标题
                    </label>
                    <Input
                      id="about-editor-optout-hide-title"
                      value={draft.optOutHideTitle}
                      maxLength={500}
                      onChange={(e) =>
                        updateDraft("optOutHideTitle", e.target.value)
                      }
                    />
                  </div>
                  <AboutRichTextField
                    label="仅隐藏致谢说明"
                    rows={2}
                    value={draft.optOutHideDesc}
                    members={mentionMembers}
                    onChange={(next) => updateDraft("optOutHideDesc", next)}
                  />
                </div>

                <div className="space-y-3 pt-2 border-t border-line">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="about-editor-optout-remove-title"
                      className="text-xs font-medium text-ink-secondary"
                    >
                      彻底移除标题
                    </label>
                    <Input
                      id="about-editor-optout-remove-title"
                      value={draft.optOutRemoveTitle}
                      maxLength={500}
                      onChange={(e) =>
                        updateDraft("optOutRemoveTitle", e.target.value)
                      }
                    />
                  </div>
                  <AboutRichTextField
                    label="彻底移除说明"
                    rows={2}
                    value={draft.optOutRemoveDesc}
                    members={mentionMembers}
                    onChange={(next) => updateDraft("optOutRemoveDesc", next)}
                  />
                </div>
              </section>

              <section className="rounded-card border border-line bg-surface p-4 sm:p-5 space-y-4">
                <h2 className="text-sm font-semibold text-ink">合规声明与开源信息</h2>

                <AboutRichTextField
                  label="免责与外链声明"
                  rows={3}
                  value={draft.disclaimer}
                  members={mentionMembers}
                  onChange={(next) => updateDraft("disclaimer", next)}
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="about-editor-license"
                      className="text-xs font-medium text-ink-secondary"
                    >
                      开源协议
                    </label>
                    <Input
                      id="about-editor-license"
                      value={draft.license}
                      maxLength={500}
                      onChange={(e) => updateDraft("license", e.target.value)}
                      placeholder="MIT"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="about-editor-repo-url"
                      className="text-xs font-medium text-ink-secondary"
                    >
                      开源仓库链接（可选）
                    </label>
                    <Input
                      id="about-editor-repo-url"
                      value={draft.repositoryUrl}
                      maxLength={2048}
                      aria-invalid={!isValidExternalHttpUrl(draft.repositoryUrl) || undefined}
                      onChange={(e) =>
                        updateDraft("repositoryUrl", e.target.value)
                      }
                      placeholder="https://github.com/..."
                      className="font-mono"
                    />
                  </div>
                </div>
                {!isValidExternalHttpUrl(draft.repositoryUrl) ? (
                  <p className="text-xs text-status-danger">
                    开源仓库链接需以 http:// 或 https:// 开头。
                  </p>
                ) : null}
              </section>
            </>
          ) : null}
        </div>

        {/* 右栏：实时预览 */}
        <aside
          aria-label="前台实时预览"
          className={cn(
            "min-w-0 lg:sticky lg:top-16 lg:max-h-[calc(100vh-5.5rem)] lg:overflow-y-auto rounded-card border border-line bg-canvas",
            mobilePane === "edit" && "hidden lg:block",
          )}
        >
          <div className="sticky top-0 z-10 flex items-center justify-between gap-2 px-4 py-2.5 border-b border-line bg-surface">
            <div className="flex items-center gap-2 min-w-0">
              <Eye className="size-3.5 text-ink-muted shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span className="text-xs font-medium text-ink truncate">
                实时预览
              </span>
              <span className="text-[11px] font-mono text-ink-muted">
                {activeTabMeta.path}
              </span>
            </div>
            <Link
              to={activeTabMeta.path}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[11px] text-ink-secondary hover:text-ink ui-focus-ring rounded-xs shrink-0"
            >
              <span>新窗口打开</span>
              <ArrowUpRight className="size-3" strokeWidth={1.75} aria-hidden="true" />
            </Link>
          </div>

          <div className="p-4 sm:p-5">
            {activeTab === "about" ? (
              <AboutOverviewView
                data={previewData}
                directory={previewDirectory}
                onNavigateTab={setActiveTab}
                previewMode
              />
            ) : activeTab === "credits" ? (
              <CreditsOverviewView
                data={previewData}
                directory={previewDirectory}
                onNavigateTab={setActiveTab}
              />
            ) : (
              <FaqOverviewView
                data={previewData}
                directory={previewDirectory}
                onNavigateTab={setActiveTab}
                previewMode
              />
            )}
          </div>
        </aside>
      </div>

      <AdminConfirmDialog
        open={resetOpen}
        onOpenChange={setResetOpen}
        title="恢复默认关于页配置？"
        description="将清除数据库中的自定义关于页配置，/about、/credits 与 /faq 将恢复展示系统默认文案与默认列表。此操作不会影响跟踪 UP 与贡献者数据。"
        confirmLabel="恢复默认"
        variant="destructive"
        busy={resetting}
        onConfirm={handleResetConfirm}
      />
    </div>
  );
}
