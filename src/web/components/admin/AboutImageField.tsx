import {
  useId,
  useRef,
  useState,
  type DragEvent,
  type ReactNode,
} from "react";
import { ImageOff, Loader2, Upload, X } from "lucide-react";
import { resolveArtworkDisplayUrl } from "@/shared/mediaProxy";
import { uploadAboutAsset } from "@/web/api/admin";
import { UploaderAvatar } from "@/web/components/UploaderAvatar";
import { Button, Input, toast } from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import { extractErrorMessage } from "@/web/pages/admin/adminUtils";

export interface AboutImageFieldProps {
  id?: string;
  label: string;
  value: string | null;
  onChange: (next: string | null) => void;
  description?: string;
  placeholder?: string;
  aspect?: "landscape" | "avatar";
  avatarName?: string;
  extraAction?: ReactNode;
  disabled?: boolean;
  className?: string;
}

const LOCAL_ASSET_RE =
  /^\/api\/media\/assets\/[a-f0-9-]+\.(?:png|jpe?g|webp|gif|avif)$/;

export function isValidAboutImageUrl(raw: string | null): boolean {
  if (raw === null) return true;
  const v = raw.trim();
  if (!v) return true;
  if (LOCAL_ASSET_RE.test(v)) return true;
  try {
    const url = new URL(v);
    return (
      /^https:\/\//i.test(v) &&
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !/[\s\\]/.test(v)
    );
  } catch {
    return false;
  }
}

export function AboutImageField({
  id,
  label,
  value,
  onChange,
  description,
  placeholder = "粘贴 https:// 图片地址或拖入图片上传",
  aspect = "landscape",
  avatarName = "主播",
  extraAction,
  disabled = false,
  className,
}: AboutImageFieldProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [failedPreviewUrl, setFailedPreviewUrl] = useState<string | null>(null);

  const trimmed = value?.trim() || "";
  const urlValid = isValidAboutImageUrl(value);
  const displayUrl = urlValid ? resolveArtworkDisplayUrl(trimmed) : null;

  const handleFile = async (file: File) => {
    if (disabled || uploading) return;
    if (!file.type.startsWith("image/")) {
      toast.error("请选择 PNG、JPG、WebP、GIF 或 AVIF 图片文件");
      return;
    }
    setUploading(true);
    try {
      const res = await uploadAboutAsset(file);
      setFailedPreviewUrl(null);
      onChange(res.url);
      toast.success("图片已上传");
    } catch (err: unknown) {
      toast.error(extractErrorMessage(err));
    } finally {
      setUploading(false);
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    if (disabled || uploading) return;
    const file = event.dataTransfer.files?.[0];
    if (file) {
      void handleFile(file);
    }
  };

  return (
    <div className={cn("space-y-2 min-w-0", className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={inputId} className="text-xs font-medium text-ink-secondary">
          {label}
        </label>
        {description ? (
          <span className="text-[11px] text-ink-muted">{description}</span>
        ) : null}
      </div>

      <div
        onDragOver={(event) => {
          event.preventDefault();
          if (!disabled && !uploading) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={cn(
          "rounded-control border border-dashed p-3 transition-colors duration-150 space-y-3",
          dragging
            ? "border-accent bg-accent-soft/40"
            : "border-line bg-surface-muted/40",
        )}
      >
        <div
          className={cn(
            "flex gap-3 min-w-0",
            aspect === "avatar" ? "items-center" : "flex-col sm:flex-row sm:items-center",
          )}
        >
          {aspect === "avatar" ? (
            <UploaderAvatar
              url={displayUrl}
              name={avatarName}
              size="lg"
              className="shrink-0"
            />
          ) : displayUrl && failedPreviewUrl !== displayUrl ? (
            <div className="w-full sm:w-44 aspect-video shrink-0 rounded-control border border-line bg-surface overflow-hidden">
              <img
                src={displayUrl}
                alt={`${label}预览`}
                referrerPolicy="no-referrer"
                onError={() => setFailedPreviewUrl(displayUrl)}
                className="h-full w-full object-cover block"
              />
            </div>
          ) : (
            <div className="w-full sm:w-44 aspect-video shrink-0 rounded-control border border-line bg-surface flex flex-col items-center justify-center gap-1 text-ink-muted">
              <ImageOff className="size-4" strokeWidth={1.75} aria-hidden="true" />
              <span className="text-[11px]">
                {trimmed && urlValid ? "图片加载失败" : "未设置配图"}
              </span>
            </div>
          )}

          <div className="flex-1 min-w-0 space-y-2">
            <Input
              id={inputId}
              type="text"
              value={value ?? ""}
              disabled={disabled || uploading}
              aria-invalid={!urlValid || undefined}
              placeholder={placeholder}
              onChange={(event) => {
                setFailedPreviewUrl(null);
                const next = event.target.value;
                onChange(next.trim() ? next : null);
              }}
              className="h-8 text-xs font-mono"
            />

            <div className="flex flex-wrap items-center gap-1.5">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                className="hidden"
                disabled={disabled || uploading}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) {
                    void handleFile(file);
                  }
                }}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={disabled || uploading}
                onClick={() => fileInputRef.current?.click()}
              >
                {uploading ? (
                  <Loader2 className="size-3.5 animate-spin" strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <Upload className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                )}
                <span>{uploading ? "上传中…" : trimmed ? "更换本地图片" : "上传本地图片"}</span>
              </Button>

              {extraAction}

              {trimmed ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={disabled || uploading}
                  onClick={() => {
                    setFailedPreviewUrl(null);
                    onChange(null);
                  }}
                >
                  <X className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                  <span>清除</span>
                </Button>
              ) : null}
            </div>
          </div>
        </div>

        {!urlValid ? (
          <p className="text-xs text-status-danger leading-snug">
            图片地址需以 https:// 开头，或通过上方按钮上传本地图片。
          </p>
        ) : null}
      </div>
    </div>
  );
}
