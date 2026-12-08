import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { useSearchParams } from "react-router";
import {
  ArrowDown,
  ArrowUp,
  Bot,
  ChevronRight,
  Database,
  Globe,
  ListOrdered,
  Loader2,
  Plus,
  Radio,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Tag,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  CLIP_SCORING_DEFAULTS,
  type ClipFilterConfig,
  type ClipScoringConfig,
  type VideoSourcePriorityConfig,
  type VideoSourcePriorityItem,
  type WorkArtworkProvider,
  type WorkCategory,
  type WorkLookupConfig,
} from "@/shared/types";
import {
  getClipFilterSettings,
  getStreamQuickTags,
  getVideoSourcePrioritySettings,
  getWorkLookupSettings,
  resetClipFilterSettings,
  resetStreamQuickTags,
  resetVideoSourcePrioritySettings,
  resetWorkLookupSettings,
  saveClipFilterSettings,
  saveStreamQuickTags,
  saveVideoSourcePrioritySettings,
  saveWorkLookupSettings,
  type SettingResponse,
} from "@/web/api/admin";
import {
  AdminConfirmDialog,
  AdminPageHeader,
  AdminStateView,
} from "@/web/components/admin";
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
  WORK_ARTWORK_PROVIDER_LABEL,
  WORK_CATEGORIES,
  WORK_LOOKUP_PROVIDER_LABEL,
  extractErrorMessage,
  formatBeijingDateTime,
  getWorkCategoryLabel,
  isAbortError,
} from "@/web/pages/admin/adminUtils";
import { ArchiveSyncSettingsPanel } from "./ArchiveSyncSettingsPanel";
import { IncompleteVideoScanPanel } from "./IncompleteVideoScanPanel";
import { RuntimeOpsSettingsPanel } from "./RuntimeOpsSettingsPanel";
import { SiteProfileSettingsPanel } from "./SiteProfileSettingsPanel";
import { TrackerOpsPanel } from "./TrackerOpsPanel";
import { WorkLookupSecretsCard } from "./WorkLookupSecretsCard";

interface ClipFormState {
  minDurationSec: string;
  maxDurationSec: string;
  minViews: string;
  maxPerWork: string;
  maxPerStream: string;
  minRuleScoreForAi: string;
  autoPublishMinScore: string;
  officialCredit: string;
  trackedClipperCredit: string;
  repeatUploaderCredit: string;
  repeatUploaderMinClips: string;
  excludeKeywords: string[];
}

interface ClipFormErrors {
  minDurationSec?: string;
  maxDurationSec?: string;
  minViews?: string;
  maxPerWork?: string;
  maxPerStream?: string;
  minRuleScoreForAi?: string;
  autoPublishMinScore?: string;
  officialCredit?: string;
  trackedClipperCredit?: string;
  repeatUploaderCredit?: string;
  repeatUploaderMinClips?: string;
  newKeyword?: string;
}

type SettingsSection =
  | "site-profile"
  | "tags"
  | "clip"
  | "lookup"
  | "video-priority"
  | "automation"
  | "runtime-ops"
  | "tracker";
type ResetTarget =
  | Exclude<
      SettingsSection,
      "site-profile" | "automation" | "runtime-ops" | "tracker"
    >
  | null;

const SETTINGS_SECTIONS: readonly {
  id: SettingsSection;
  label: string;
  icon: LucideIcon;
}[] = [
  { id: "site-profile", label: "站点基础", icon: Globe },
  { id: "tags", label: "直播快捷标签", icon: Tag },
  { id: "clip", label: "切片过滤规则", icon: SlidersHorizontal },
  { id: "lookup", label: "外部作品库检索", icon: Database },
  { id: "video-priority", label: "录播源与体检", icon: ListOrdered },
  { id: "automation", label: "自动采集与网关", icon: Bot },
  { id: "runtime-ops", label: "运行与安全", icon: ShieldCheck },
  { id: "tracker", label: "国内节点运维", icon: Radio },
];

function parseSettingsSection(raw: string | null): SettingsSection {
  if (
    raw === "site-profile" ||
    raw === "clip" ||
    raw === "lookup" ||
    raw === "tags" ||
    raw === "video-priority" ||
    raw === "automation" ||
    raw === "runtime-ops" ||
    raw === "tracker"
  ) {
    return raw;
  }
  return "tags";
}

function clipConfigToForm(config: ClipFilterConfig): ClipFormState {
  const scoring = config.scoring;
  return {
    minDurationSec:
      config.minDurationSec != null ? String(config.minDurationSec) : "",
    maxDurationSec:
      config.maxDurationSec != null ? String(config.maxDurationSec) : "",
    minViews: config.minViews != null ? String(config.minViews) : "",
    maxPerWork: config.maxPerWork != null ? String(config.maxPerWork) : "",
    maxPerStream:
      config.maxPerStream != null ? String(config.maxPerStream) : "",
    minRuleScoreForAi:
      scoring?.minRuleScoreForAi != null
        ? String(scoring.minRuleScoreForAi)
        : "",
    autoPublishMinScore:
      scoring?.autoPublishMinScore != null
        ? String(scoring.autoPublishMinScore)
        : "",
    officialCredit:
      scoring?.officialCredit != null ? String(scoring.officialCredit) : "",
    trackedClipperCredit:
      scoring?.trackedClipperCredit != null
        ? String(scoring.trackedClipperCredit)
        : "",
    repeatUploaderCredit:
      scoring?.repeatUploaderCredit != null
        ? String(scoring.repeatUploaderCredit)
        : "",
    repeatUploaderMinClips:
      scoring?.repeatUploaderMinClips != null
        ? String(scoring.repeatUploaderMinClips)
        : "",
    excludeKeywords: [...(config.excludeKeywords ?? [])],
  };
}

function parseOptionalInt(
  raw: string,
  label: string,
): { ok: true; value: number | null } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: null };
  const n = Number(trimmed);
  if (!Number.isSafeInteger(n) || n < 0) {
    return { ok: false, error: `${label}需为非负整数` };
  }
  return { ok: true, value: n === 0 ? 0 : n };
}

function isOptionalIntFieldDirty(
  raw: string,
  saved: number | null | undefined,
): boolean {
  const parsed = parseOptionalInt(raw, "");
  if (!parsed.ok) return true;
  return parsed.value !== (saved ?? null);
}

function parseOptionalNumber(
  raw: string,
  label: string,
): { ok: true; value: number | null } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: null };
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n < 0) {
    return { ok: false, error: `${label}需为非负数字` };
  }
  return { ok: true, value: n === 0 ? 0 : n };
}

function isOptionalNumberFieldDirty(
  raw: string,
  saved: number | null | undefined,
): boolean {
  const parsed = parseOptionalNumber(raw, "");
  if (!parsed.ok) return true;
  return parsed.value !== (saved ?? null);
}

function areStringArraysEqual(
  a: readonly string[],
  b: readonly string[],
): boolean {
  if (a.length !== b.length) return false;
  return a.every((item, idx) => item === b[idx]);
}

const ARTWORK_PROVIDERS: readonly WorkArtworkProvider[] = [
  "bangumi",
  "tmdb",
  "steam",
  "igdb",
  "vndb",
  "steamgriddb",
  "anilist",
];

export function SettingsManager() {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeSection = parseSettingsSection(searchParams.get("section"));
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // 1. 直播快捷标签（草稿常驻顶层，切组不丢失）
  const [quickTagsMeta, setQuickTagsMeta] =
    useState<SettingResponse<string[]> | null>(null);
  const [quickTagsDraft, setQuickTagsDraft] = useState<string[]>([]);
  const [newTagInput, setNewTagInput] = useState("");
  const [newTagError, setNewTagError] = useState<string | null>(null);
  const [savingTags, setSavingTags] = useState(false);

  // 2. 切片过滤配置（草稿常驻顶层，切组不丢失）
  const [clipMeta, setClipMeta] =
    useState<SettingResponse<ClipFilterConfig> | null>(null);
  const [clipForm, setClipForm] = useState<ClipFormState>(() =>
    clipConfigToForm({}),
  );
  const [clipErrors, setClipErrors] = useState<ClipFormErrors>({});
  const [newKeywordInput, setNewKeywordInput] = useState("");
  const [savingClip, setSavingClip] = useState(false);

  // 3. 外部作品库检索配置（按单项静默防重入，不锁整页或引发其他开关闪烁）
  const [lookupMeta, setLookupMeta] =
    useState<SettingResponse<WorkLookupConfig> | null>(null);
  const pendingLookupKeysRef = useRef<Set<string>>(new Set());
  const [pendingLookupCount, setPendingLookupCount] = useState(0);

  const [priorityMeta, setPriorityMeta] =
    useState<SettingResponse<VideoSourcePriorityConfig> | null>(null);
  const [priorityLoadError, setPriorityLoadError] = useState<string | null>(null);
  const [priorityDraft, setPriorityDraft] = useState<VideoSourcePriorityItem[]>([]);
  const [priorityName, setPriorityName] = useState("");
  const [priorityUid, setPriorityUid] = useState("");
  const [priorityError, setPriorityError] = useState<{ field: "name" | "uid"; message: string } | null>(null);
  const [savingPriority, setSavingPriority] = useState(false);

  // 恢复默认二次确认 AlertDialog
  const [resetTarget, setResetTarget] = useState<ResetTarget>(null);
  const [resetting, setResetting] = useState(false);

  // 子面板未保存状态汇总
  const [siteProfileDirty, setSiteProfileDirty] = useState(false);
  const [runtimeOpsDirty, setRuntimeOpsDirty] = useState(false);
  const [lookupSecretsDirty, setLookupSecretsDirty] = useState(false);

  const loadPriority = useCallback(async (signal?: AbortSignal) => {
    setPriorityLoadError(null);
    try {
      const result = await getVideoSourcePrioritySettings(signal);
      if (signal?.aborted) return;
      setPriorityMeta(result);
      setPriorityDraft(result.config.uploaderOrder);
    } catch (error) {
      if (!signal?.aborted && !isAbortError(error)) {
        setPriorityLoadError(extractErrorMessage(error));
      }
    }
  }, []);

  const loadAll = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setLoadError(null);
    void loadPriority(controller.signal);
    try {
      const [tagsRes, clipRes, lookupRes] = await Promise.all([
        getStreamQuickTags(controller.signal),
        getClipFilterSettings(controller.signal),
        getWorkLookupSettings(controller.signal),
      ]);
      setQuickTagsMeta(tagsRes);
      setQuickTagsDraft(tagsRes.config);
      setClipMeta(clipRes);
      setClipForm(clipConfigToForm(clipRes.config));
      setLookupMeta(lookupRes);
    } catch (err) {
      if (isAbortError(err)) return;
      setLoadError(extractErrorMessage(err));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [loadPriority]);

  useEffect(() => {
    void loadAll();
    return () => {
      abortRef.current?.abort();
    };
  }, [loadAll]);

  const handleSelectSection = useCallback(
    (next: SettingsSection) => {
      setSearchParams(
        (prev) => {
          const params = new URLSearchParams(prev);
          if (next === "tags") {
            params.delete("section");
          } else {
            params.set("section", next);
          }
          return params;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const handleTabKeyDown = (
    e: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    let nextIndex: number | null = null;
    if (e.key === "ArrowDown" || e.key === "ArrowRight") {
      nextIndex = (index + 1) % SETTINGS_SECTIONS.length;
    } else if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
      nextIndex =
        (index - 1 + SETTINGS_SECTIONS.length) % SETTINGS_SECTIONS.length;
    } else if (e.key === "Home") {
      nextIndex = 0;
    } else if (e.key === "End") {
      nextIndex = SETTINGS_SECTIONS.length - 1;
    }

    if (nextIndex !== null) {
      e.preventDefault();
      handleSelectSection(SETTINGS_SECTIONS[nextIndex].id);
      tabRefs.current[nextIndex]?.focus();
    }
  };

  // ==================== 未保存状态计算 ====================
  const tagsDirty = useMemo(() => {
    if (!quickTagsMeta) return false;
    return !areStringArraysEqual(quickTagsDraft, quickTagsMeta.config);
  }, [quickTagsDraft, quickTagsMeta]);

  const clipDirty = useMemo(() => {
    if (!clipMeta) return false;
    const saved = clipMeta.config;
    const savedScoring = saved.scoring;
    if (isOptionalIntFieldDirty(clipForm.minDurationSec, saved.minDurationSec))
      return true;
    if (isOptionalIntFieldDirty(clipForm.maxDurationSec, saved.maxDurationSec))
      return true;
    if (isOptionalIntFieldDirty(clipForm.minViews, saved.minViews)) return true;
    if (isOptionalIntFieldDirty(clipForm.maxPerWork, saved.maxPerWork))
      return true;
    if (isOptionalIntFieldDirty(clipForm.maxPerStream, saved.maxPerStream))
      return true;
    if (
      isOptionalNumberFieldDirty(
        clipForm.minRuleScoreForAi,
        savedScoring?.minRuleScoreForAi,
      )
    )
      return true;
    if (
      isOptionalNumberFieldDirty(
        clipForm.autoPublishMinScore,
        savedScoring?.autoPublishMinScore,
      )
    )
      return true;
    if (
      isOptionalNumberFieldDirty(
        clipForm.officialCredit,
        savedScoring?.officialCredit,
      )
    )
      return true;
    if (
      isOptionalNumberFieldDirty(
        clipForm.trackedClipperCredit,
        savedScoring?.trackedClipperCredit,
      )
    )
      return true;
    if (
      isOptionalNumberFieldDirty(
        clipForm.repeatUploaderCredit,
        savedScoring?.repeatUploaderCredit,
      )
    )
      return true;
    if (
      isOptionalIntFieldDirty(
        clipForm.repeatUploaderMinClips,
        savedScoring?.repeatUploaderMinClips,
      )
    )
      return true;
    return !areStringArraysEqual(
      clipForm.excludeKeywords,
      saved.excludeKeywords ?? [],
    );
  }, [clipForm, clipMeta]);

  const priorityDirty = priorityMeta !== null && (
    priorityDraft.length !== priorityMeta.config.uploaderOrder.length ||
    priorityDraft.some((item, index) => {
      const saved = priorityMeta.config.uploaderOrder[index];
      return item.uid !== saved.uid || item.name !== saved.name;
    })
  );
  const priorityBusy = savingPriority || (resetting && resetTarget === "video-priority");
  const dirtyBySection: Record<SettingsSection, boolean> = {
    "site-profile": siteProfileDirty,
    tags: tagsDirty,
    clip: clipDirty,
    lookup: lookupSecretsDirty,
    "video-priority": priorityDirty,
    automation: false,
    "runtime-ops": runtimeOpsDirty,
    tracker: false,
  };

  // ==================== 1. 直播快捷标签 ====================
  const handleAddQuickTag = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = newTagInput.trim();
    if (!cleaned) return;
    if (quickTagsDraft.includes(cleaned)) {
      setNewTagError(`标签「${cleaned}」已存在`);
      return;
    }
    setNewTagError(null);
    setQuickTagsDraft((prev) => [...prev, cleaned]);
    setNewTagInput("");
  };

  const handleDiscardQuickTags = () => {
    if (!quickTagsMeta) return;
    setQuickTagsDraft(quickTagsMeta.config);
    setNewTagInput("");
    setNewTagError(null);
  };

  const handleSaveQuickTags = async () => {
    if (!tagsDirty || savingTags) return;
    setSavingTags(true);
    try {
      const res = await saveStreamQuickTags(quickTagsDraft);
      setQuickTagsMeta(res);
      setQuickTagsDraft(res.config);
      toast.success("已保存直播快捷筛选标签");
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setSavingTags(false);
    }
  };

  // ==================== 2. 切片过滤配置 ====================
  const handleAddKeyword = () => {
    const cleaned = newKeywordInput.trim();
    if (!cleaned) return;
    if (clipForm.excludeKeywords.includes(cleaned)) {
      setClipErrors((prev) => ({
        ...prev,
        newKeyword: `排除词「${cleaned}」已存在`,
      }));
      return;
    }
    setClipErrors((prev) => ({ ...prev, newKeyword: undefined }));
    setClipForm((prev) => ({
      ...prev,
      excludeKeywords: [...prev.excludeKeywords, cleaned],
    }));
    setNewKeywordInput("");
  };

  const handleDiscardClipFilter = () => {
    if (!clipMeta) return;
    setClipForm(clipConfigToForm(clipMeta.config));
    setClipErrors({});
    setNewKeywordInput("");
  };

  const handleSaveClipFilter = async (e: FormEvent) => {
    e.preventDefault();
    if (!clipDirty || savingClip) return;

    const errors: ClipFormErrors = {};
    const minDur = parseOptionalInt(clipForm.minDurationSec, "最小时长");
    if (!minDur.ok) errors.minDurationSec = minDur.error;

    const maxDur = parseOptionalInt(clipForm.maxDurationSec, "最大时长");
    if (!maxDur.ok) errors.maxDurationSec = maxDur.error;

    if (
      minDur.ok &&
      maxDur.ok &&
      minDur.value !== null &&
      maxDur.value !== null &&
      minDur.value > maxDur.value
    ) {
      errors.maxDurationSec = "最大时长不能小于最小时长";
    }

    const minViews = parseOptionalInt(clipForm.minViews, "最低播放量");
    if (!minViews.ok) errors.minViews = minViews.error;

    const maxPerWork = parseOptionalInt(clipForm.maxPerWork, "单作品上限");
    if (!maxPerWork.ok) errors.maxPerWork = maxPerWork.error;

    const maxPerStream = parseOptionalInt(clipForm.maxPerStream, "单场次上限");
    if (!maxPerStream.ok) errors.maxPerStream = maxPerStream.error;

    const minRuleScoreForAi = parseOptionalNumber(
      clipForm.minRuleScoreForAi,
      "进入 AI 裁决最低规则分",
    );
    if (!minRuleScoreForAi.ok)
      errors.minRuleScoreForAi = minRuleScoreForAi.error;

    const autoPublishMinScore = parseOptionalNumber(
      clipForm.autoPublishMinScore,
      "自动上架总分线",
    );
    if (!autoPublishMinScore.ok)
      errors.autoPublishMinScore = autoPublishMinScore.error;

    const officialCredit = parseOptionalNumber(
      clipForm.officialCredit,
      "主播官号基础分",
    );
    if (!officialCredit.ok) errors.officialCredit = officialCredit.error;

    const trackedClipperCredit = parseOptionalNumber(
      clipForm.trackedClipperCredit,
      "固定切片员基础分",
    );
    if (!trackedClipperCredit.ok)
      errors.trackedClipperCredit = trackedClipperCredit.error;

    const repeatUploaderCredit = parseOptionalNumber(
      clipForm.repeatUploaderCredit,
      "常客散投加分",
    );
    if (!repeatUploaderCredit.ok)
      errors.repeatUploaderCredit = repeatUploaderCredit.error;

    const repeatUploaderMinClips = parseOptionalInt(
      clipForm.repeatUploaderMinClips,
      "常客最少切片",
    );
    if (!repeatUploaderMinClips.ok)
      errors.repeatUploaderMinClips = repeatUploaderMinClips.error;

    if (Object.keys(errors).length > 0) {
      setClipErrors(errors);
      return;
    }

    setClipErrors({});
    setSavingClip(true);
    try {
      const scoring: ClipScoringConfig = {};
      if (minRuleScoreForAi.ok && minRuleScoreForAi.value !== null) {
        scoring.minRuleScoreForAi = minRuleScoreForAi.value;
      }
      if (autoPublishMinScore.ok && autoPublishMinScore.value !== null) {
        scoring.autoPublishMinScore = autoPublishMinScore.value;
      }
      if (officialCredit.ok && officialCredit.value !== null) {
        scoring.officialCredit = officialCredit.value;
      }
      if (trackedClipperCredit.ok && trackedClipperCredit.value !== null) {
        scoring.trackedClipperCredit = trackedClipperCredit.value;
      }
      if (repeatUploaderCredit.ok && repeatUploaderCredit.value !== null) {
        scoring.repeatUploaderCredit = repeatUploaderCredit.value;
      }
      if (repeatUploaderMinClips.ok && repeatUploaderMinClips.value !== null) {
        scoring.repeatUploaderMinClips = repeatUploaderMinClips.value;
      }

      const payload: ClipFilterConfig = {
        minDurationSec: minDur.ok ? minDur.value : null,
        maxDurationSec: maxDur.ok ? maxDur.value : null,
        minViews: minViews.ok ? minViews.value : null,
        maxPerWork: maxPerWork.ok ? maxPerWork.value : null,
        maxPerStream: maxPerStream.ok ? maxPerStream.value : null,
        excludeKeywords: clipForm.excludeKeywords,
        ...(Object.keys(scoring).length > 0 ? { scoring } : {}),
      };
      const res = await saveClipFilterSettings(payload);
      setClipMeta(res);
      setClipForm(clipConfigToForm(res.config));
      toast.success("已保存切片过滤参数");
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setSavingClip(false);
    }
  };

  // ==================== 3. 外部作品库检索配置 ====================
  const handleToggleProvider = async (provider: WorkArtworkProvider) => {
    if (!lookupMeta || resetting) return;
    const lockKey = `provider:${provider}`;
    if (pendingLookupKeysRef.current.has(lockKey)) return;

    const prevEnabled = lookupMeta.config.providers[provider].enabled;
    const nextEnabled = !prevEnabled;

    pendingLookupKeysRef.current.add(lockKey);
    setPendingLookupCount(pendingLookupKeysRef.current.size);

    // 乐观更新仅作用于当前开关，不锁整组控件
    setLookupMeta((prev) =>
      prev
        ? {
            ...prev,
            config: {
              ...prev.config,
              providers: {
                ...prev.config.providers,
                [provider]: {
                  ...prev.config.providers[provider],
                  enabled: nextEnabled,
                },
              },
            },
          }
        : prev,
    );

    try {
      const res = await saveWorkLookupSettings({
        providers: { [provider]: { enabled: nextEnabled } },
      });
      setLookupMeta((prev) =>
        prev
          ? {
              ...prev,
              customized: res.customized,
              updatedAt: res.updatedAt,
              config: {
                ...prev.config,
                providers: {
                  ...prev.config.providers,
                  [provider]: res.config.providers[provider],
                },
              },
            }
          : res,
      );
      toast.success(
        `已${nextEnabled ? "启用" : "停用"} ${WORK_ARTWORK_PROVIDER_LABEL[provider]} 数据源`,
      );
    } catch (err) {
      setLookupMeta((prev) =>
        prev
          ? {
              ...prev,
              config: {
                ...prev.config,
                providers: {
                  ...prev.config.providers,
                  [provider]: {
                    ...prev.config.providers[provider],
                    enabled: prevEnabled,
                  },
                },
              },
            }
          : prev,
      );
      toast.error(extractErrorMessage(err));
    } finally {
      pendingLookupKeysRef.current.delete(lockKey);
      setPendingLookupCount(pendingLookupKeysRef.current.size);
    }
  };

  const handleToggleTmdbEnrich = async () => {
    if (!lookupMeta || resetting) return;
    const lockKey = "enrichTmdbTvEpisodes";
    if (pendingLookupKeysRef.current.has(lockKey)) return;

    const prevEnabled = lookupMeta.config.enrichTmdbTvEpisodes;
    const nextEnabled = !prevEnabled;

    pendingLookupKeysRef.current.add(lockKey);
    setPendingLookupCount(pendingLookupKeysRef.current.size);

    setLookupMeta((prev) =>
      prev
        ? {
            ...prev,
            config: {
              ...prev.config,
              enrichTmdbTvEpisodes: nextEnabled,
            },
          }
        : prev,
    );

    try {
      const res = await saveWorkLookupSettings({
        enrichTmdbTvEpisodes: nextEnabled,
      });
      setLookupMeta((prev) =>
        prev
          ? {
              ...prev,
              customized: res.customized,
              updatedAt: res.updatedAt,
              config: {
                ...prev.config,
                enrichTmdbTvEpisodes: res.config.enrichTmdbTvEpisodes,
              },
            }
          : res,
      );
      toast.success(
        `已${nextEnabled ? "开启" : "关闭"} TMDB 剧集总集数自动补全`,
      );
    } catch (err) {
      setLookupMeta((prev) =>
        prev
          ? {
              ...prev,
              config: {
                ...prev.config,
                enrichTmdbTvEpisodes: prevEnabled,
              },
            }
          : prev,
      );
      toast.error(extractErrorMessage(err));
    } finally {
      pendingLookupKeysRef.current.delete(lockKey);
      setPendingLookupCount(pendingLookupKeysRef.current.size);
    }
  };

  const handleAddPriority = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (priorityBusy || priorityDraft.length >= 50) return;
    const name = priorityName.trim();
    const uid = priorityUid.trim() || null;
    if (!name) {
      setPriorityError({ field: "name", message: "请输入 UP 主名称" });
      return;
    }
    if (uid && !/^\d+$/.test(uid)) {
      setPriorityError({ field: "uid", message: "B 站 UID 只能包含数字" });
      return;
    }
    if (priorityDraft.some((item) => uid
      ? item.uid === uid
      : item.uid === null && item.name.toLowerCase() === name.toLowerCase())) {
      setPriorityError({ field: uid ? "uid" : "name", message: "该 UP 主已在优先级列表中" });
      return;
    }
    setPriorityDraft((previous) => [...previous, { name, uid }]);
    setPriorityName("");
    setPriorityUid("");
    setPriorityError(null);
  };

  const movePriority = (index: number, offset: number) => {
    setPriorityDraft((previous) => {
      const next = [...previous];
      const target = index + offset;
      if (target < 0 || target >= next.length) return previous;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const handleSavePriority = async () => {
    if (!priorityDirty || priorityBusy) return;
    setSavingPriority(true);
    try {
      const result = await saveVideoSourcePrioritySettings({ uploaderOrder: priorityDraft });
      setPriorityMeta(result);
      setPriorityDraft(result.config.uploaderOrder);
      toast.success("已保存录播源优先级");
    } catch (error) {
      toast.error(extractErrorMessage(error));
    } finally {
      setSavingPriority(false);
    }
  };

  // ==================== 统一恢复默认确认 ====================
  const handleConfirmReset = async () => {
    if (!resetTarget) return;
    setResetting(true);
    try {
      if (resetTarget === "tags") {
        const res = await resetStreamQuickTags();
        setQuickTagsMeta(res);
        setQuickTagsDraft(res.config);
        setNewTagInput("");
        setNewTagError(null);
        toast.success("已恢复默认直播快捷筛选标签");
      } else if (resetTarget === "clip") {
        const res = await resetClipFilterSettings();
        setClipMeta(res);
        setClipForm(clipConfigToForm(res.config));
        setClipErrors({});
        setNewKeywordInput("");
        toast.success("已恢复默认无门槛切片过滤配置");
      } else if (resetTarget === "lookup") {
        const res = await resetWorkLookupSettings();
        setLookupMeta(res);
        toast.success("已恢复外部作品库检索默认配置");
      } else if (resetTarget === "video-priority") {
        const result = await resetVideoSourcePrioritySettings();
        setPriorityMeta(result);
        setPriorityDraft(result.config.uploaderOrder);
        setPriorityName("");
        setPriorityUid("");
        setPriorityError(null);
        toast.success("已恢复默认录播源优先级");
      }
      setResetTarget(null);
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setResetting(false);
    }
  };

  if (loading) {
    return (
      <div aria-busy="true" className="w-full space-y-5 min-w-0">
        <div className="space-y-1.5">
          <Skeleton className="h-6 w-20" />
          <Skeleton className="h-3.5 w-80 max-w-full" />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-[200px_minmax(0,1fr)] gap-4 md:gap-6 lg:gap-8 items-start">
          {/* 窄屏分段槽骨架 & 桌面左侧目录骨架 */}
          <div className="min-w-0">
            <Skeleton className="h-8 w-full rounded-lg md:hidden" />
            <div className="hidden md:flex md:flex-col gap-1">
              <Skeleton className="h-9 w-full rounded-md" />
              <Skeleton className="h-9 w-full rounded-md" />
              <Skeleton className="h-9 w-full rounded-md" />
            </div>
          </div>

          {/* 右侧单组设置面板骨架 */}
          <div className="rounded-card border border-line bg-surface overflow-hidden">
            <div className="px-5 py-4 border-b border-line space-y-2">
              <div className="flex items-center justify-between gap-3">
                <Skeleton className="h-4 w-36" />
                <Skeleton className="h-3 w-28" />
              </div>
              <Skeleton className="h-3.5 w-72 max-w-full" />
            </div>
            <div className="px-5 py-5 space-y-4">
              <div className="flex items-center gap-2">
                <Skeleton className="h-8 w-64 max-w-full rounded-md" />
                <Skeleton className="h-8 w-16 rounded-md" />
              </div>
              <div className="flex flex-wrap gap-2">
                <Skeleton className="h-6 w-16 rounded-md" />
                <Skeleton className="h-6 w-20 rounded-md" />
                <Skeleton className="h-6 w-14 rounded-md" />
                <Skeleton className="h-6 w-24 rounded-md" />
              </div>
            </div>
            <div className="px-5 py-3 border-t border-line bg-surface-muted/30 flex items-center justify-between">
              <Skeleton className="h-7 w-20 rounded-md" />
              <Skeleton className="h-7 w-24 rounded-md" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="w-full space-y-5 min-w-0">
        <AdminPageHeader
          title="设置"
          description="管理直播快捷标签、录播源、切片过滤与外部作品库。"
        />
        <div className="rounded-card border border-line bg-surface overflow-hidden">
          <AdminStateView
            variant="error"
            message={loadError}
            onRetry={() => void loadAll()}
          />
        </div>
      </div>
    );
  }

  const resetMeta: Record<
    Exclude<ResetTarget, null>,
    { title: string; description: string }
  > = {
    tags: {
      title: "恢复默认直播快捷标签？",
      description:
        "将把 stream_quick_tags 重置为系统内置默认标签，已打在历史场次上的标签不会被删除。",
    },
    clip: {
      title: "恢复默认切片过滤配置？",
      description:
        "将清空 clip_filter_config 的全部时长、播放量上限、多因子打分阈值与排除词，恢复系统默认状态。",
    },
    lookup: {
      title: "恢复默认外部作品库检索配置？",
      description:
        "将把 work_lookup_config 的数据源开关、分类优先级与排序权重恢复为系统默认设置。",
    },
    "video-priority": {
      title: "恢复默认录播源优先级？",
      description: "全局优先级将恢复为明前奶绿、虚拟JK，当前列表中的未保存调整将被清除。",
    },
  };

  return (
    <div className="w-full space-y-5 min-w-0">
      {/* 页面页头 */}
      <AdminPageHeader
        title="设置"
          description="管理直播快捷标签、录播源、切片过滤与外部作品库。"
      />

      {/* 二级分组导航：窄屏顶部底槽分段 Tab + 桌面端左侧紧凑目录 + 右侧单组面板 */}
      <div className="grid grid-cols-1 md:grid-cols-[200px_minmax(0,1fr)] gap-4 md:gap-6 lg:gap-8 items-start min-w-0">
        <nav aria-label="设置分组导航" className="min-w-0 md:sticky md:top-16">
          <div
            role="tablist"
            aria-label="设置分组"
            className={cn(
              "flex flex-row items-center gap-0.5 rounded-lg border border-line bg-surface-muted/70 p-0.5 overflow-x-auto",
              "md:flex-col md:items-stretch md:gap-1 md:rounded-none md:border-0 md:bg-transparent md:p-0 md:overflow-visible",
            )}
          >
            {SETTINGS_SECTIONS.map((item, index) => {
              const Icon = item.icon;
              const active = activeSection === item.id;
              const isDirty = dirtyBySection[item.id];
              return (
                <button
                  key={item.id}
                  ref={(el) => {
                    tabRefs.current[index] = el;
                  }}
                  id={`settings-tab-${item.id}`}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-controls={`settings-panel-${item.id}`}
                  tabIndex={active ? 0 : -1}
                  onClick={() => handleSelectSection(item.id)}
                  onKeyDown={(e) => handleTabKeyDown(e, index)}
                  className={cn(
                    "group inline-flex items-center justify-center gap-1.5 h-7 flex-1 rounded-md px-2 sm:px-2.5 text-xs whitespace-nowrap shrink-0 cursor-pointer",
                    "transition-[background-color,color,box-shadow] duration-150 ui-focus-ring",
                    "md:h-9 md:w-full md:flex-none md:justify-between md:gap-2 md:px-3 md:text-[13px]",
                    active
                      ? "bg-surface text-ink font-semibold shadow-card md:bg-surface-muted md:shadow-none"
                      : "text-ink-secondary hover:text-ink font-medium md:hover:bg-surface-muted/55",
                  )}
                >
                  <span className="inline-flex items-center gap-1.5 md:gap-2 min-w-0">
                    <Icon
                      className={cn(
                        "size-3.5 md:size-4 shrink-0 transition-colors duration-150",
                        active
                          ? "text-ink"
                          : "text-ink-muted group-hover:text-ink-secondary",
                      )}
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {isDirty ? (
                    <>
                      <span
                        className="size-1.5 rounded-full bg-accent shrink-0"
                        title="有未保存更改"
                        aria-hidden="true"
                      />
                      <span className="sr-only">（有未保存更改）</span>
                    </>
                  ) : null}
                </button>
              );
            })}
          </div>
        </nav>

        {/* 右侧单组设置面板 */}
        <div className="min-w-0">
          {/* 分组 0：站点基础身份 */}
          {activeSection === "site-profile" ? (
            <div
              id="settings-panel-site-profile"
              role="tabpanel"
              aria-labelledby="settings-tab-site-profile"
              className="min-w-0"
            >
              <SiteProfileSettingsPanel onDirtyChange={setSiteProfileDirty} />
            </div>
          ) : null}

          {/* 分组 1：直播快捷标签 */}
          {activeSection === "tags" ? (
            <section
              id="settings-panel-tags"
              role="tabpanel"
              aria-labelledby="settings-tab-tags"
              className="rounded-card border border-line bg-surface overflow-hidden min-w-0"
            >
              <div className="px-5 py-4 border-b border-line flex flex-wrap items-start justify-between gap-x-4 gap-y-1.5">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm font-semibold text-ink">
                      直播快捷标签
                    </h2>
                    <Badge
                      variant={
                        quickTagsMeta?.customized ? "accent" : "default"
                      }
                    >
                      {quickTagsMeta?.customized ? "已自定义" : "系统默认"}
                    </Badge>
                  </div>
                  <p className="text-xs text-ink-muted">
                    用于审核收件箱打标与前台直播记录的非作品常驻场次筛选。
                  </p>
                </div>
                {quickTagsMeta?.updatedAt ? (
                  <span className="text-[11px] font-mono tabular-nums text-ink-muted shrink-0">
                    更新于 {formatBeijingDateTime(quickTagsMeta.updatedAt)}
                  </span>
                ) : null}
              </div>

              <div className="px-5 py-4 space-y-4">
                <form
                  onSubmit={handleAddQuickTag}
                  className="space-y-1"
                  noValidate
                >
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <Input
                      aria-label="新快捷标签名称"
                      aria-invalid={Boolean(newTagError)}
                      value={newTagInput}
                      onChange={(e) => {
                        setNewTagInput(e.target.value);
                        if (newTagError) setNewTagError(null);
                      }}
                      placeholder="输入新标签后回车添加（如：生日回 / 联动）"
                      className="sm:max-w-xs border-transparent bg-surface-muted/70 shadow-none hover:bg-surface-muted focus-visible:border-line-strong focus-visible:bg-surface"
                    />
                    <Button
                      type="submit"
                      variant="outline"
                      size="sm"
                      disabled={savingTags || !newTagInput.trim()}
                      className="h-8 shrink-0 self-start sm:self-auto"
                    >
                      <Plus
                        className="size-3.5"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      添加
                    </Button>
                  </div>
                  {newTagError ? (
                    <p className="text-xs text-status-danger">{newTagError}</p>
                  ) : null}
                </form>

                <div className="flex flex-wrap gap-1.5">
                  {quickTagsDraft.length === 0 ? (
                    <span className="text-xs text-ink-muted">
                      当前无快捷标签
                    </span>
                  ) : (
                    quickTagsDraft.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1 rounded-md border border-line bg-surface-muted/65 pl-2.5 pr-1 py-1 text-xs font-medium text-ink"
                      >
                        <span>{tag}</span>
                        <button
                          type="button"
                          disabled={savingTags}
                          aria-label={`移除标签 ${tag}`}
                          onClick={() =>
                            setQuickTagsDraft((prev) =>
                              prev.filter((item) => item !== tag),
                            )
                          }
                          className="inline-flex size-4 items-center justify-center rounded text-ink-muted hover:bg-surface hover:text-ink cursor-pointer transition-colors disabled:opacity-50"
                        >
                          <X
                            className="size-3"
                            strokeWidth={2}
                            aria-hidden="true"
                          />
                        </button>
                      </span>
                    ))
                  )}
                </div>
              </div>

              <div className="px-5 py-3 border-t border-line bg-surface-muted/30 flex flex-wrap items-center justify-between gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={savingTags}
                  onClick={() => setResetTarget("tags")}
                  className="text-ink-muted hover:text-ink"
                >
                  <RotateCcw
                    className="size-3.5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  恢复默认
                </Button>
                <div className="flex items-center gap-2">
                  {tagsDirty ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={savingTags}
                      onClick={handleDiscardQuickTags}
                      className="text-ink-secondary hover:text-ink"
                    >
                      放弃更改
                    </Button>
                  ) : null}
                  <Button
                    size="sm"
                    disabled={!tagsDirty || savingTags}
                    onClick={() => void handleSaveQuickTags()}
                  >
                    {savingTags ? (
                      <Loader2
                        className="size-3.5 animate-spin"
                        aria-hidden="true"
                      />
                    ) : null}
                    保存标签配置
                  </Button>
                </div>
              </div>
            </section>
          ) : null}

          {/* 分组 2：切片动态过滤规则 */}
          {activeSection === "clip" ? (
            <section
              id="settings-panel-clip"
              role="tabpanel"
              aria-labelledby="settings-tab-clip"
              className="rounded-card border border-line bg-surface overflow-hidden min-w-0"
            >
              <div className="px-5 py-4 border-b border-line flex flex-wrap items-start justify-between gap-x-4 gap-y-1.5">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm font-semibold text-ink">
                      切片动态过滤规则
                    </h2>
                    <Badge
                      variant={clipMeta?.customized ? "accent" : "default"}
                    >
                      {clipMeta?.customized
                        ? "已自定义"
                        : "系统默认（不限门槛）"}
                    </Badge>
                  </div>
                  <p className="text-xs text-ink-muted">
                    时长与播放量等过滤项留空表示不做硬性限制；多因子打分阈值留空时采用系统默认分值。
                  </p>
                </div>
                {clipMeta?.updatedAt ? (
                  <span className="text-[11px] font-mono tabular-nums text-ink-muted shrink-0">
                    更新于 {formatBeijingDateTime(clipMeta.updatedAt)}
                  </span>
                ) : null}
              </div>

              <form onSubmit={handleSaveClipFilter} noValidate>
                <div className="px-5 py-4 space-y-4">
                  {/* 第一组：时长范围（秒） */}
                  <div className="space-y-2.5">
                    <h3 className="text-xs font-medium text-ink">
                      时长范围（秒）
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div className="space-y-1">
                        <label
                          htmlFor="clip-min-dur"
                          className="block text-xs font-medium text-ink-secondary"
                        >
                          最小时长
                        </label>
                        <Input
                          id="clip-min-dur"
                          type="number"
                          min={0}
                          step={1}
                          placeholder="不限"
                          aria-invalid={Boolean(clipErrors.minDurationSec)}
                          value={clipForm.minDurationSec}
                          onChange={(e) => {
                            setClipForm((prev) => ({
                              ...prev,
                              minDurationSec: e.target.value,
                            }));
                            if (clipErrors.minDurationSec) {
                              setClipErrors((prev) => ({
                                ...prev,
                                minDurationSec: undefined,
                              }));
                            }
                          }}
                          className="font-mono tabular-nums"
                        />
                        {clipErrors.minDurationSec ? (
                          <p className="text-xs text-status-danger">
                            {clipErrors.minDurationSec}
                          </p>
                        ) : null}
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor="clip-max-dur"
                          className="block text-xs font-medium text-ink-secondary"
                        >
                          最大时长
                        </label>
                        <Input
                          id="clip-max-dur"
                          type="number"
                          min={0}
                          step={1}
                          placeholder="不限"
                          aria-invalid={Boolean(clipErrors.maxDurationSec)}
                          value={clipForm.maxDurationSec}
                          onChange={(e) => {
                            setClipForm((prev) => ({
                              ...prev,
                              maxDurationSec: e.target.value,
                            }));
                            if (clipErrors.maxDurationSec) {
                              setClipErrors((prev) => ({
                                ...prev,
                                maxDurationSec: undefined,
                              }));
                            }
                          }}
                          className="font-mono tabular-nums"
                        />
                        {clipErrors.maxDurationSec ? (
                          <p className="text-xs text-status-danger">
                            {clipErrors.maxDurationSec}
                          </p>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  {/* 第二组：门槛与保留上限 */}
                  <div className="space-y-2.5 pt-4 border-t border-line/70">
                    <h3 className="text-xs font-medium text-ink">
                      门槛与保留上限
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                      <div className="space-y-1">
                        <label
                          htmlFor="clip-min-views"
                          className="block text-xs font-medium text-ink-secondary"
                        >
                          最低播放量
                        </label>
                        <Input
                          id="clip-min-views"
                          type="number"
                          min={0}
                          step={1}
                          placeholder="不限"
                          aria-invalid={Boolean(clipErrors.minViews)}
                          value={clipForm.minViews}
                          onChange={(e) => {
                            setClipForm((prev) => ({
                              ...prev,
                              minViews: e.target.value,
                            }));
                            if (clipErrors.minViews) {
                              setClipErrors((prev) => ({
                                ...prev,
                                minViews: undefined,
                              }));
                            }
                          }}
                          className="font-mono tabular-nums"
                        />
                        {clipErrors.minViews ? (
                          <p className="text-xs text-status-danger">
                            {clipErrors.minViews}
                          </p>
                        ) : null}
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor="clip-max-work"
                          className="block text-xs font-medium text-ink-secondary"
                        >
                          单作品上限（条）
                        </label>
                        <Input
                          id="clip-max-work"
                          type="number"
                          min={0}
                          step={1}
                          placeholder="不限"
                          aria-invalid={Boolean(clipErrors.maxPerWork)}
                          value={clipForm.maxPerWork}
                          onChange={(e) => {
                            setClipForm((prev) => ({
                              ...prev,
                              maxPerWork: e.target.value,
                            }));
                            if (clipErrors.maxPerWork) {
                              setClipErrors((prev) => ({
                                ...prev,
                                maxPerWork: undefined,
                              }));
                            }
                          }}
                          className="font-mono tabular-nums"
                        />
                        {clipErrors.maxPerWork ? (
                          <p className="text-xs text-status-danger">
                            {clipErrors.maxPerWork}
                          </p>
                        ) : null}
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor="clip-max-stream"
                          className="block text-xs font-medium text-ink-secondary"
                        >
                          单场次上限（条）
                        </label>
                        <Input
                          id="clip-max-stream"
                          type="number"
                          min={0}
                          step={1}
                          placeholder="不限"
                          aria-invalid={Boolean(clipErrors.maxPerStream)}
                          value={clipForm.maxPerStream}
                          onChange={(e) => {
                            setClipForm((prev) => ({
                              ...prev,
                              maxPerStream: e.target.value,
                            }));
                            if (clipErrors.maxPerStream) {
                              setClipErrors((prev) => ({
                                ...prev,
                                maxPerStream: undefined,
                              }));
                            }
                          }}
                          className="font-mono tabular-nums"
                        />
                        {clipErrors.maxPerStream ? (
                          <p className="text-xs text-status-danger">
                            {clipErrors.maxPerStream}
                          </p>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  {/* 第三组：多因子打分与自动上架阈值 */}
                  <div className="space-y-3 pt-4 border-t border-line/70">
                    <div className="space-y-0.5">
                      <h3 className="text-xs font-medium text-ink">
                        多因子打分与自动上架阈值
                      </h3>
                      <p className="text-xs text-ink-muted">
                        留空时采用系统默认分值；用于切片规则预筛、AI
                        裁决准入与自动静默上架。
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div className="space-y-1 min-w-0">
                        <label
                          htmlFor="clip-scoring-min-ai"
                          className="block text-xs font-medium text-ink-secondary"
                        >
                          进入 AI 裁决最低规则分
                        </label>
                        <Input
                          id="clip-scoring-min-ai"
                          type="number"
                          min={0}
                          step="any"
                          placeholder={`默认 ${CLIP_SCORING_DEFAULTS.minRuleScoreForAi}`}
                          aria-invalid={Boolean(clipErrors.minRuleScoreForAi)}
                          value={clipForm.minRuleScoreForAi}
                          onChange={(e) => {
                            setClipForm((prev) => ({
                              ...prev,
                              minRuleScoreForAi: e.target.value,
                            }));
                            if (clipErrors.minRuleScoreForAi) {
                              setClipErrors((prev) => ({
                                ...prev,
                                minRuleScoreForAi: undefined,
                              }));
                            }
                          }}
                          className="font-mono tabular-nums"
                        />
                        {clipErrors.minRuleScoreForAi ? (
                          <p className="text-xs text-status-danger">
                            {clipErrors.minRuleScoreForAi}
                          </p>
                        ) : null}
                      </div>

                      <div className="space-y-1 min-w-0">
                        <label
                          htmlFor="clip-scoring-auto-publish"
                          className="block text-xs font-medium text-ink-secondary"
                        >
                          自动上架总分线
                        </label>
                        <Input
                          id="clip-scoring-auto-publish"
                          type="number"
                          min={0}
                          step="any"
                          placeholder={`默认 ${CLIP_SCORING_DEFAULTS.autoPublishMinScore}`}
                          aria-invalid={Boolean(clipErrors.autoPublishMinScore)}
                          value={clipForm.autoPublishMinScore}
                          onChange={(e) => {
                            setClipForm((prev) => ({
                              ...prev,
                              autoPublishMinScore: e.target.value,
                            }));
                            if (clipErrors.autoPublishMinScore) {
                              setClipErrors((prev) => ({
                                ...prev,
                                autoPublishMinScore: undefined,
                              }));
                            }
                          }}
                          className="font-mono tabular-nums"
                        />
                        {clipErrors.autoPublishMinScore ? (
                          <p className="text-xs text-status-danger">
                            {clipErrors.autoPublishMinScore}
                          </p>
                        ) : null}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                      <div className="space-y-1 min-w-0">
                        <label
                          htmlFor="clip-scoring-official"
                          className="block text-xs font-medium text-ink-secondary"
                        >
                          主播官号基础分
                        </label>
                        <Input
                          id="clip-scoring-official"
                          type="number"
                          min={0}
                          step="any"
                          placeholder={`默认 ${CLIP_SCORING_DEFAULTS.officialCredit}`}
                          aria-invalid={Boolean(clipErrors.officialCredit)}
                          value={clipForm.officialCredit}
                          onChange={(e) => {
                            setClipForm((prev) => ({
                              ...prev,
                              officialCredit: e.target.value,
                            }));
                            if (clipErrors.officialCredit) {
                              setClipErrors((prev) => ({
                                ...prev,
                                officialCredit: undefined,
                              }));
                            }
                          }}
                          className="font-mono tabular-nums"
                        />
                        {clipErrors.officialCredit ? (
                          <p className="text-xs text-status-danger">
                            {clipErrors.officialCredit}
                          </p>
                        ) : null}
                      </div>

                      <div className="space-y-1 min-w-0">
                        <label
                          htmlFor="clip-scoring-clipper"
                          className="block text-xs font-medium text-ink-secondary"
                        >
                          固定切片员基础分
                        </label>
                        <Input
                          id="clip-scoring-clipper"
                          type="number"
                          min={0}
                          step="any"
                          placeholder={`默认 ${CLIP_SCORING_DEFAULTS.trackedClipperCredit}`}
                          aria-invalid={Boolean(
                            clipErrors.trackedClipperCredit,
                          )}
                          value={clipForm.trackedClipperCredit}
                          onChange={(e) => {
                            setClipForm((prev) => ({
                              ...prev,
                              trackedClipperCredit: e.target.value,
                            }));
                            if (clipErrors.trackedClipperCredit) {
                              setClipErrors((prev) => ({
                                ...prev,
                                trackedClipperCredit: undefined,
                              }));
                            }
                          }}
                          className="font-mono tabular-nums"
                        />
                        {clipErrors.trackedClipperCredit ? (
                          <p className="text-xs text-status-danger">
                            {clipErrors.trackedClipperCredit}
                          </p>
                        ) : null}
                      </div>

                      <div className="space-y-1 min-w-0">
                        <label
                          htmlFor="clip-scoring-repeat-credit"
                          className="block text-xs font-medium text-ink-secondary"
                        >
                          常客散投加分
                        </label>
                        <Input
                          id="clip-scoring-repeat-credit"
                          type="number"
                          min={0}
                          step="any"
                          placeholder={`默认 ${CLIP_SCORING_DEFAULTS.repeatUploaderCredit}`}
                          aria-invalid={Boolean(
                            clipErrors.repeatUploaderCredit,
                          )}
                          value={clipForm.repeatUploaderCredit}
                          onChange={(e) => {
                            setClipForm((prev) => ({
                              ...prev,
                              repeatUploaderCredit: e.target.value,
                            }));
                            if (clipErrors.repeatUploaderCredit) {
                              setClipErrors((prev) => ({
                                ...prev,
                                repeatUploaderCredit: undefined,
                              }));
                            }
                          }}
                          className="font-mono tabular-nums"
                        />
                        {clipErrors.repeatUploaderCredit ? (
                          <p className="text-xs text-status-danger">
                            {clipErrors.repeatUploaderCredit}
                          </p>
                        ) : null}
                      </div>

                      <div className="space-y-1 min-w-0">
                        <label
                          htmlFor="clip-scoring-repeat-min"
                          className="block text-xs font-medium text-ink-secondary"
                        >
                          常客最少切片（条）
                        </label>
                        <Input
                          id="clip-scoring-repeat-min"
                          type="number"
                          min={0}
                          step={1}
                          placeholder={`默认 ${CLIP_SCORING_DEFAULTS.repeatUploaderMinClips}`}
                          aria-invalid={Boolean(
                            clipErrors.repeatUploaderMinClips,
                          )}
                          value={clipForm.repeatUploaderMinClips}
                          onChange={(e) => {
                            setClipForm((prev) => ({
                              ...prev,
                              repeatUploaderMinClips: e.target.value,
                            }));
                            if (clipErrors.repeatUploaderMinClips) {
                              setClipErrors((prev) => ({
                                ...prev,
                                repeatUploaderMinClips: undefined,
                              }));
                            }
                          }}
                          className="font-mono tabular-nums"
                        />
                        {clipErrors.repeatUploaderMinClips ? (
                          <p className="text-xs text-status-danger">
                            {clipErrors.repeatUploaderMinClips}
                          </p>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  {/* 排除噪音关键词 */}
                  <div className="space-y-2.5 pt-4 border-t border-line/70">
                    <h3 className="text-xs font-medium text-ink">
                      排除噪音关键词
                    </h3>

                    <div className="space-y-1">
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                        <Input
                          aria-label="新增排除关键词"
                          aria-invalid={Boolean(clipErrors.newKeyword)}
                          value={newKeywordInput}
                          onChange={(e) => {
                            setNewKeywordInput(e.target.value);
                            if (clipErrors.newKeyword) {
                              setClipErrors((prev) => ({
                                ...prev,
                                newKeyword: undefined,
                              }));
                            }
                          }}
                          onKeyDown={(e) => {
                            if (
                              e.nativeEvent.isComposing ||
                              e.keyCode === 229
                            ) {
                              return;
                            }
                            if (e.key === "Enter") {
                              e.preventDefault();
                              handleAddKeyword();
                            }
                          }}
                          placeholder="输入要过滤的噪音词后回车添加..."
                          className="sm:max-w-xs border-transparent bg-surface-muted/70 shadow-none hover:bg-surface-muted focus-visible:border-line-strong focus-visible:bg-surface"
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={savingClip || !newKeywordInput.trim()}
                          onClick={handleAddKeyword}
                          className="h-8 shrink-0 self-start sm:self-auto"
                        >
                          <Plus
                            className="size-3.5"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                          添加排除词
                        </Button>
                      </div>
                      {clipErrors.newKeyword ? (
                        <p className="text-xs text-status-danger">
                          {clipErrors.newKeyword}
                        </p>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {clipForm.excludeKeywords.length === 0 ? (
                        <span className="text-xs text-ink-muted">
                          暂未配置排除词
                        </span>
                      ) : (
                        clipForm.excludeKeywords.map((kw) => (
                          <span
                            key={kw}
                            className="inline-flex items-center gap-1 rounded-md border border-line bg-surface-muted/65 pl-2.5 pr-1 py-1 text-xs text-ink-secondary"
                          >
                            <span>{kw}</span>
                            <button
                              type="button"
                              disabled={savingClip}
                              onClick={() =>
                                setClipForm((prev) => ({
                                  ...prev,
                                  excludeKeywords: prev.excludeKeywords.filter(
                                    (x) => x !== kw,
                                  ),
                                }))
                              }
                              aria-label={`移除排除词 ${kw}`}
                              className="inline-flex size-4 items-center justify-center rounded text-ink-muted hover:bg-surface hover:text-ink cursor-pointer transition-colors disabled:opacity-50"
                            >
                              <X
                                className="size-3"
                                strokeWidth={2}
                                aria-hidden="true"
                              />
                            </button>
                          </span>
                        ))
                      )}
                    </div>
                  </div>
                </div>

                <div className="px-5 py-3 border-t border-line bg-surface-muted/30 flex flex-wrap items-center justify-between gap-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={savingClip}
                    onClick={() => setResetTarget("clip")}
                    className="text-ink-muted hover:text-ink"
                  >
                    <RotateCcw
                      className="size-3.5"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    恢复默认
                  </Button>
                  <div className="flex items-center gap-2">
                    {clipDirty ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={savingClip}
                        onClick={handleDiscardClipFilter}
                        className="text-ink-secondary hover:text-ink"
                      >
                        放弃更改
                      </Button>
                    ) : null}
                    <Button
                      type="submit"
                      size="sm"
                      disabled={!clipDirty || savingClip}
                    >
                      {savingClip ? (
                        <Loader2
                          className="size-3.5 animate-spin"
                          aria-hidden="true"
                        />
                      ) : null}
                      保存过滤配置
                    </Button>
                  </div>
                </div>
              </form>
            </section>
          ) : null}

          {/* 分组 3：外部作品库检索配置 */}
          {activeSection === "lookup" && lookupMeta ? (
            <div
              id="settings-panel-lookup"
              role="tabpanel"
              aria-labelledby="settings-tab-lookup"
              className="space-y-4 min-w-0"
            >
              <WorkLookupSecretsCard onDirtyChange={setLookupSecretsDirty} />

              <section className="rounded-card border border-line bg-surface overflow-hidden min-w-0">
              <div className="px-5 py-4 border-b border-line flex flex-wrap items-start justify-between gap-x-4 gap-y-1.5">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm font-semibold text-ink">
                      外部作品库检索配置
                    </h2>
                    <Badge
                      variant={lookupMeta.customized ? "accent" : "default"}
                    >
                      {lookupMeta.customized ? "已自定义" : "系统默认"}
                    </Badge>
                  </div>
                  <p className="text-xs text-ink-muted">
                    控制外部多源检索的数据源开关、分类优先顺序与 TMDB 集数补全。
                  </p>
                </div>
                {lookupMeta.updatedAt ? (
                  <span className="text-[11px] font-mono tabular-nums text-ink-muted shrink-0">
                    更新于 {formatBeijingDateTime(lookupMeta.updatedAt)}
                  </span>
                ) : null}
              </div>

              <div className="px-5 py-4 space-y-4">
                {/* 4 个数据源：sm:grid-cols-2 紧凑双列开关网格（仅单层轻分割线，无嵌套卡片） */}
                <div className="space-y-2">
                  <h3 className="text-xs font-medium text-ink">数据源开关</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 border-y border-line">
                    {ARTWORK_PROVIDERS.map((provider, idx) => {
                      const cfg = lookupMeta.config.providers[provider];
                      const endpoint = cfg.apiBaseUrl ?? "官方默认接口";
                      return (
                        <div
                          key={provider}
                          className={cn(
                            "py-3 flex items-center justify-between gap-3 min-w-0",
                            idx === 1 && "border-t border-line sm:border-t-0",
                            idx >= 2 && "border-t border-line",
                            idx % 2 === 0
                              ? "sm:border-r sm:border-line sm:pr-4"
                              : "sm:pl-4",
                          )}
                        >
                          <div className="min-w-0">
                            <p className="text-[13px] font-medium text-ink leading-snug">
                              {WORK_ARTWORK_PROVIDER_LABEL[provider]}
                            </p>
                            <p
                              className="text-xs font-mono tabular-nums text-ink-muted truncate mt-0.5"
                              title={`单源上限 ${cfg.maxResults} 条 · ${endpoint}`}
                            >
                              单源上限 {cfg.maxResults} 条 · {endpoint}
                            </p>
                          </div>
                          <Switch
                            checked={cfg.enabled}
                            disabled={resetting}
                            aria-label={`切换 ${WORK_ARTWORK_PROVIDER_LABEL[provider]} 数据源`}
                            onCheckedChange={() =>
                              void handleToggleProvider(provider)
                            }
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* TMDB 剧集总集数自动补全（独立紧凑开关行） */}
                <div className="flex items-center justify-between gap-4 py-1 min-w-0">
                  <div className="min-w-0">
                    <p className="text-[13px] font-medium text-ink">
                      TMDB 剧集总集数自动补全
                    </p>
                    <p className="text-xs text-ink-muted mt-0.5">
                      检索剧集候选时自动拉取详情接口以补充总集数元数据。
                    </p>
                  </div>
                  <Switch
                    checked={lookupMeta.config.enrichTmdbTvEpisodes}
                    disabled={resetting}
                    aria-label="切换 TMDB 剧集自动补全总集数"
                    onCheckedChange={() => void handleToggleTmdbEnrich()}
                  />
                </div>

                {/* 只读策略参考：视觉降噪轻折叠，不喧宾夺主 */}
                <details className="group border-t border-line/70 pt-3">
                  <summary className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-ink-muted hover:text-ink cursor-pointer select-none list-none [&::-webkit-details-marker]:hidden rounded-sm ui-focus-ring">
                    <span className="inline-flex items-center gap-1.5 font-medium text-ink-secondary group-hover:text-ink transition-colors duration-150">
                      <ChevronRight
                        className="size-3.5 text-ink-muted transition-transform duration-150 group-open:rotate-90"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      只读检索策略（分类源优先级与排序权重）
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-ink-muted">
                      含集数 {lookupMeta.config.ranking.hasEpisodesWeight} · 双图{" "}
                      {lookupMeta.config.ranking.hasDualArtworkWeight} · 降权噪音
                      {lookupMeta.config.ranking.demoteUnmatchedNoise
                        ? "开启"
                        : "关闭"}
                    </span>
                  </summary>

                  <div className="pt-3 pl-5 space-y-2.5 text-xs">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-5 gap-y-1">
                      {(
                        ["all", ...WORK_CATEGORIES] as Array<
                          WorkCategory | "all"
                        >
                      ).map((cat) => (
                        <div
                          key={cat}
                          className="flex items-center justify-between gap-2 py-1 border-b border-line/60 min-w-0"
                        >
                          <span className="text-ink-muted shrink-0">
                            {cat === "all"
                              ? "全部分类"
                              : getWorkCategoryLabel(cat)}
                          </span>
                          <span className="font-mono text-ink-secondary truncate">
                            {lookupMeta.config.categoryProviders[cat]
                              .map((p) => WORK_LOOKUP_PROVIDER_LABEL[p])
                              .join(" / ")}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </details>
              </div>

              <div className="px-5 py-3 border-t border-line bg-surface-muted/30 flex flex-wrap items-center justify-between gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={resetting || pendingLookupCount > 0}
                  onClick={() => setResetTarget("lookup")}
                  className="text-ink-muted hover:text-ink"
                >
                  <RotateCcw
                    className="size-3.5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  恢复默认
                </Button>
                <span className="text-xs text-ink-muted">开关切换即时生效</span>
              </div>
            </section>
            </div>
          ) : null}
          <div
            id="settings-panel-video-priority"
            role="tabpanel"
            aria-labelledby="settings-tab-video-priority"
            hidden={activeSection !== "video-priority"}
          >
            <section className="space-y-4 rounded-card border border-line bg-surface p-5">
              <div className="space-y-1">
                <h2 className="text-sm font-semibold text-ink">录播源 UP 主优先级</h2>
                <p className="text-xs leading-relaxed text-ink-secondary">
                  可用源优先 → 单场手动排序 → 完整优先于不全 → UP 主优先级 → 单条优先于多段 → 入库时间。
                </p>
              </div>
              {priorityLoadError ? (
                <AdminStateView variant="error" message={priorityLoadError} onRetry={() => void loadPriority(abortRef.current?.signal)} />
              ) : !priorityMeta ? (
                <div aria-busy="true" aria-label="正在加载录播源优先级" className="space-y-2">
                  <Skeleton className="h-8 w-full" />
                  <Skeleton className="h-20 w-full" />
                </div>
              ) : (
                <>
                  <form
                    aria-label="添加优先 UP 主"
                    onSubmit={handleAddPriority}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && event.nativeEvent.isComposing) event.preventDefault();
                    }}
                    className="flex flex-wrap items-start gap-2"
                  >
                    <div className="min-w-40 flex-1 space-y-1">
                      <label htmlFor="priority-name" className="block text-xs text-ink-secondary">UP 主名称（必填）</label>
                      <Input id="priority-name" name="name" required maxLength={100}
                        value={priorityName} disabled={priorityBusy}
                        aria-invalid={priorityError?.field === "name"}
                        aria-describedby={priorityError?.field === "name" ? "priority-error" : undefined}
                        onChange={(event) => { setPriorityName(event.target.value); setPriorityError(null); }}
                      />
                      {priorityError?.field === "name" && <p id="priority-error" role="alert" className="text-xs text-status-danger">{priorityError.message}</p>}
                    </div>
                    <div className="min-w-36 flex-1 space-y-1">
                      <label htmlFor="priority-uid" className="block text-xs text-ink-secondary">B 站 UID（可选）</label>
                      <Input id="priority-uid" name="uid" inputMode="numeric" spellCheck={false}
                        value={priorityUid} disabled={priorityBusy}
                        aria-invalid={priorityError?.field === "uid"}
                        aria-describedby={priorityError?.field === "uid" ? "priority-error" : undefined}
                        onChange={(event) => { setPriorityUid(event.target.value); setPriorityError(null); }}
                      />
                      {priorityError?.field === "uid" && <p id="priority-error" role="alert" className="text-xs text-status-danger">{priorityError.message}</p>}
                    </div>
                    <Button type="submit" variant="outline" className="mt-5" disabled={priorityBusy || priorityDraft.length >= 50}>
                      <Plus aria-hidden="true" /> 添加
                    </Button>
                  </form>
                  {priorityDraft.length === 50 && <p className="text-xs text-ink-muted">最多添加 50 位 UP 主。</p>}
                  {priorityDraft.length ? (
                    <ol className="divide-y divide-line rounded-lg border border-line">
                      {priorityDraft.map((item, index) => (
                        <li key={item.uid ? `uid:${item.uid}` : `name:${item.name}`} className="flex items-center gap-3 px-3 py-2">
                          <span className="text-xs tabular-nums text-ink-muted">{index + 1}</span>
                          <span className="min-w-0 flex-1 break-words text-sm text-ink">
                            {item.name}
                            {item.uid && <span className="ml-2 text-xs tabular-nums text-ink-muted">{item.uid}</span>}
                          </span>
                          <div className="flex items-center gap-1">
                            <Button type="button" variant="ghost" size="icon" aria-label={`上移 ${item.name}`} title="上移" disabled={priorityBusy || index === 0} onClick={() => movePriority(index, -1)}>
                              <ArrowUp aria-hidden="true" />
                            </Button>
                            <Button type="button" variant="ghost" size="icon" aria-label={`下移 ${item.name}`} title="下移" disabled={priorityBusy || index === priorityDraft.length - 1} onClick={() => movePriority(index, 1)}>
                              <ArrowDown aria-hidden="true" />
                            </Button>
                            <Button type="button" variant="ghost" size="icon" aria-label={`移除 ${item.name}`} title="移除" disabled={priorityBusy} onClick={() => setPriorityDraft((previous) => previous.filter((entry) => entry !== item))}>
                              <X aria-hidden="true" />
                            </Button>
                          </div>
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p className="text-sm text-ink-muted">尚未设置优先 UP 主。</p>
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <Button type="button" disabled={!priorityDirty || priorityBusy} onClick={() => void handleSavePriority()}>
                      {savingPriority && <Loader2 className="animate-spin" aria-hidden="true" />}
                      保存优先级
                    </Button>
                    <Button type="button" variant="outline" disabled={priorityBusy} onClick={() => setResetTarget("video-priority")}>
                      <RotateCcw aria-hidden="true" /> 恢复默认
                    </Button>
                  </div>
                </>
              )}
            </section>
            <IncompleteVideoScanPanel />
          </div>

          {activeSection === "automation" ? (
            <div
              id="settings-panel-automation"
              role="tabpanel"
              aria-labelledby="settings-tab-automation"
              className="min-w-0"
            >
              <ArchiveSyncSettingsPanel />
            </div>
          ) : null}

          {activeSection === "runtime-ops" ? (
            <div
              id="settings-panel-runtime-ops"
              role="tabpanel"
              aria-labelledby="settings-tab-runtime-ops"
              className="min-w-0"
            >
              <RuntimeOpsSettingsPanel onDirtyChange={setRuntimeOpsDirty} />
            </div>
          ) : null}

          {activeSection === "tracker" ? (
            <div
              id="settings-panel-tracker"
              role="tabpanel"
              aria-labelledby="settings-tab-tracker"
              className="min-w-0"
            >
              <TrackerOpsPanel />
            </div>
          ) : null}
        </div>
      </div>

      {/* 恢复默认确认弹窗 */}
      <AdminConfirmDialog
        open={Boolean(resetTarget)}
        onOpenChange={(open) => {
          if (!open && !resetting) setResetTarget(null);
        }}
        title={resetTarget ? resetMeta[resetTarget].title : "确认恢复默认？"}
        description={resetTarget ? resetMeta[resetTarget].description : ""}
        confirmLabel="确认恢复默认"
        variant="destructive"
        busy={resetting}
        onConfirm={handleConfirmReset}
      />
    </div>
  );
}
