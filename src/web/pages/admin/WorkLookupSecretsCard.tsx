import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { KeyRound, Loader2, Trash2 } from "lucide-react";
import type {
  SecretFieldView,
  WorkLookupSecretsPatch,
  WorkLookupSecretsView,
} from "@/shared/types";
import {
  getWorkLookupSecrets,
  updateWorkLookupSecrets,
} from "@/web/api/admin";
import { AdminStateView } from "@/web/components/admin";
import { Badge, Button, Input, Skeleton, toast } from "@/web/components/ui";
import {
  extractErrorMessage,
  formatBeijingDateTime,
  isAbortError,
} from "@/web/pages/admin/adminUtils";

type SecretKey =
  | "tmdbApiToken"
  | "igdbClientId"
  | "igdbClientSecret"
  | "steamGridDbApiKey";

const SECRET_FIELDS: readonly {
  key: SecretKey;
  clearKey: keyof WorkLookupSecretsPatch;
  label: string;
  envName: string;
  placeholder: string;
}[] = [
  {
    key: "tmdbApiToken",
    clearKey: "clearTmdbApiToken",
    label: "TMDB API Token",
    envName: "TMDB_API_TOKEN",
    placeholder: "输入 TMDB Read Access Token",
  },
  {
    key: "igdbClientId",
    clearKey: "clearIgdbClientId",
    label: "IGDB Client ID",
    envName: "IGDB_CLIENT_ID",
    placeholder: "输入 Twitch 应用 Client ID",
  },
  {
    key: "igdbClientSecret",
    clearKey: "clearIgdbClientSecret",
    label: "IGDB Client Secret",
    envName: "IGDB_CLIENT_SECRET",
    placeholder: "输入 Twitch 应用 Client Secret",
  },
  {
    key: "steamGridDbApiKey",
    clearKey: "clearSteamGridDbApiKey",
    label: "SteamGridDB API Key",
    envName: "STEAMGRIDDB_API_KEY",
    placeholder: "输入 SteamGridDB API Key",
  },
];

function SecretSourceBadge({ field }: { field: SecretFieldView }) {
  if (field.source === "db") {
    return <Badge variant="success">数据库已加密</Badge>;
  }
  if (field.source === "env") {
    return <Badge variant="outline">环境变量</Badge>;
  }
  return <Badge variant="default">未配置</Badge>;
}

export interface WorkLookupSecretsCardProps {
  onDirtyChange?: (dirty: boolean) => void;
}

export function WorkLookupSecretsCard({
  onDirtyChange,
}: WorkLookupSecretsCardProps) {
  const [view, setView] = useState<WorkLookupSecretsView | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Record<SecretKey, string>>({
    tmdbApiToken: "",
    igdbClientId: "",
    igdbClientSecret: "",
    steamGridDbApiKey: "",
  });
  const [saving, setSaving] = useState(false);
  const [clearingKey, setClearingKey] = useState<SecretKey | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await getWorkLookupSecrets(signal);
      if (signal?.aborted) return;
      setView(res);
    } catch (err) {
      if (isAbortError(err)) return;
      setLoadError(extractErrorMessage(err));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const isDirty = useMemo(
    () => Object.values(draft).some((v) => v.trim().length > 0),
    [draft],
  );

  useEffect(() => {
    onDirtyChange?.(isDirty);
    return () => onDirtyChange?.(false);
  }, [isDirty, onDirtyChange]);

  const handleDiscard = () => {
    setDraft({
      tmdbApiToken: "",
      igdbClientId: "",
      igdbClientSecret: "",
      steamGridDbApiKey: "",
    });
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!isDirty || saving) return;

    const patch: WorkLookupSecretsPatch = {};
    for (const item of SECRET_FIELDS) {
      const val = draft[item.key].trim();
      if (val) patch[item.key] = val;
    }

    setSaving(true);
    try {
      const res = await updateWorkLookupSecrets(patch);
      setView(res);
      handleDiscard();
      toast.success("外部作品库 API 凭据已加密保存并即时生效");
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleClear = async (
    key: SecretKey,
    clearKey: keyof WorkLookupSecretsPatch,
    label: string,
  ) => {
    if (saving || clearingKey) return;
    setClearingKey(key);
    try {
      const res = await updateWorkLookupSecrets({ [clearKey]: true });
      setView(res);
      toast.success(`已清除网页存储的 ${label}，回退至环境变量`);
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setClearingKey(null);
    }
  };

  if (loading && !view) {
    return (
      <div
        aria-busy="true"
        className="rounded-card border border-line bg-surface overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-line space-y-1.5">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-3.5 w-80 max-w-full" />
        </div>
        <div className="px-5 py-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Skeleton className="h-14 w-full rounded-md" />
          <Skeleton className="h-14 w-full rounded-md" />
          <Skeleton className="h-14 w-full rounded-md" />
          <Skeleton className="h-14 w-full rounded-md" />
        </div>
      </div>
    );
  }

  if (loadError && !view) {
    return (
      <div className="rounded-card border border-line bg-surface overflow-hidden">
        <AdminStateView
          variant="error"
          title="加载作品库 API 凭据失败"
          message={loadError}
          retryLabel="重试"
          onRetry={() => void load()}
        />
      </div>
    );
  }

  if (!view) return null;

  const busy = saving || clearingKey !== null;

  return (
    <section className="rounded-card border border-line bg-surface overflow-hidden min-w-0">
      <div className="px-5 py-4 border-b border-line flex flex-wrap items-start justify-between gap-x-4 gap-y-1.5">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <KeyRound
              className="size-4 text-ink-secondary shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <h2 className="text-sm font-semibold text-ink">
              外部作品库 API 凭据
            </h2>
          </div>
          <p className="text-xs text-ink-muted">
            用于检索影视与游戏条目及高清横竖封面；网页保存的密钥以 AES-256-GCM 加密存储并优先于{" "}
            <code className="font-mono text-ink-secondary">.env</code>，清空后自动回退环境变量。
          </p>
        </div>
        {view.updatedAt ? (
          <span className="text-[11px] font-mono tabular-nums text-ink-muted shrink-0">
            更新于 {formatBeijingDateTime(view.updatedAt)}
          </span>
        ) : null}
      </div>

      <form onSubmit={handleSave} noValidate>
        <div className="px-5 py-4 grid grid-cols-1 md:grid-cols-2 gap-4">
          {SECRET_FIELDS.map((item) => {
            const field = view[item.key];
            const isClearing = clearingKey === item.key;
            return (
              <div key={item.key} className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <label
                    htmlFor={`lookup-secret-${item.key}`}
                    className="text-xs font-medium text-ink-secondary"
                  >
                    {item.label}
                  </label>
                  <div className="flex items-center gap-1.5">
                    <SecretSourceBadge field={field} />
                    {field.source === "db" ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-5 px-1.5 text-[11px] text-ink-secondary hover:text-status-danger"
                        disabled={busy}
                        onClick={() =>
                          void handleClear(item.key, item.clearKey, item.label)
                        }
                      >
                        {isClearing ? (
                          <Loader2
                            className="size-3 animate-spin"
                            aria-hidden="true"
                          />
                        ) : (
                          <Trash2 className="size-3" aria-hidden="true" />
                        )}
                        清除
                      </Button>
                    ) : null}
                  </div>
                </div>
                <Input
                  id={`lookup-secret-${item.key}`}
                  type="password"
                  autoComplete="new-password"
                  spellCheck={false}
                  disabled={busy}
                  value={draft[item.key]}
                  placeholder={
                    field.configured
                      ? `当前：${field.masked ?? "已配置"}，留空保持不变`
                      : item.placeholder
                  }
                  className="font-mono"
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      [item.key]: e.target.value,
                    }))
                  }
                />
              </div>
            );
          })}
        </div>

        <div className="px-5 py-3 border-t border-line bg-surface-muted/30 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-ink-muted">
            仅提交已输入新值的字段，独立保存不影响下方检索开关配置。
          </span>
          <div className="flex items-center gap-2">
            {isDirty ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={handleDiscard}
                className="text-ink-secondary hover:text-ink"
              >
                放弃更改
              </Button>
            ) : null}
            <Button type="submit" size="sm" disabled={!isDirty || busy}>
              {saving ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              ) : null}
              保存 API 凭据
            </Button>
          </div>
        </div>
      </form>
    </section>
  );
}
