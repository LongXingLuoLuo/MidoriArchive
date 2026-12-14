import { CLIPS_ENABLED } from "@/shared/features";
import { useEffect, useState } from "react";
import { siteConfig } from "@/config/site.config";
import { isGameCategory, type ClipDto, type StreamDetailDto, type StreamVideoDto, type WorkDto } from "@/shared/types";
import { batchCreateWorks, createWork, deleteAdminClip, deleteStream, deleteStreamVideo, deleteWork, getStream, getStreamQuickTags, getWork, listWorks, upsertStreamWork, type CreateWorkInput } from "@/web/api/admin";
import { EditStreamDialog } from "@/web/components/admin/EditStreamDialog";
import { AdminConfirmDialog } from "@/web/components/admin/AdminConfirmDialog";
import { WorkManualEditModal, WorkReclassifyModal } from "@/web/components/admin/WorkEditModals";
import type { InboxStreamQuickAction } from "@/web/components/admin/InboxStreamRow";
import { Button, Skeleton, toast } from "@/web/components/ui";
import { AdminModal } from "@/web/pages/admin/AdminModal";
import { WorkArtworkModal } from "@/web/pages/admin/WorkArtworkModal";
import { WorkClipsModal } from "@/web/pages/admin/WorkClipsModal";
import { WorkLookupPicker, type SingleStreamProgressInput, type WorkLookupPickerSelection } from "@/web/pages/admin/WorkLookupPicker";
import { WorkRebindSourceModal } from "@/web/pages/admin/WorkRebindSourceModal";
import { extractErrorMessage, isAbortError } from "@/web/pages/admin/adminUtils";

export type WorkEditorMode = "artwork" | "clips" | "rebind" | "reclassify" | "manual";
export interface WorkEditorHostProps {
  workId: string | null;
  mode: WorkEditorMode | null;
  onClose: () => void;
  onWorkUpdated: (updated: WorkDto) => void;
  onClipsChanged?: () => void;
}

function LoadModal({ open, error, onClose, onRetry }: { open: boolean; error: string | null; onClose: () => void; onRetry: () => void }) {
  return <AdminModal open={open} onClose={onClose} title="加载编辑器" size="sm">
    {error ? (
      <div className="space-y-3 py-2 text-center">
        <p className="text-sm text-status-danger">{error}</p>
        <Button size="sm" variant="outline" onClick={onRetry}>重试</Button>
      </div>
    ) : (
      <Skeleton className="h-20 w-full rounded-md" />
    )}
  </AdminModal>;
}

export function WorkEditorHost({ workId, mode, onClose, onWorkUpdated, onClipsChanged }: WorkEditorHostProps) {
  const [work, setWork] = useState<WorkDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!workId || !mode || (!CLIPS_ENABLED && mode === "clips")) return;
    const controller = new AbortController();
    setWork(null);
    setError(null);
    void getWork(workId, controller.signal).then((value) => {
      if (!controller.signal.aborted) setWork(value);
    }).catch((err: unknown) => {
      if (!controller.signal.aborted && !isAbortError(err)) setError(extractErrorMessage(err));
    });
    return () => controller.abort();
  }, [workId, mode, retry]);
  if (!workId || !mode || (!CLIPS_ENABLED && mode === "clips")) return null;
  if (!work || work.id !== workId) return <LoadModal open error={error} onClose={onClose} onRetry={() => setRetry((n) => n + 1)} />;
  const updated = (value: WorkDto) => { setWork(value); onWorkUpdated(value); };
  const saved = (value: WorkDto) => { toast.success("作品已更新"); updated(value); };
  switch (mode) {
    case "artwork": return <WorkArtworkModal work={work} onClose={onClose} onUpdated={updated} />;
    case "clips": return <WorkClipsModal work={work} open onOpenChange={(open) => { if (!open) onClose(); }} onChanged={onClipsChanged} />;
    case "rebind": return <WorkRebindSourceModal work={work} onClose={onClose} onUpdated={(value) => { saved(value); onClose(); }} />;
    case "reclassify": return <WorkReclassifyModal work={work} onClose={onClose} onUpdated={(value) => { saved(value); onClose(); }} />;
    case "manual": return <WorkManualEditModal work={work} onClose={onClose} onUpdated={(value) => { saved(value); onClose(); }} />;
  }
}

export interface StreamEditorHostProps {
  streamId: string | null;
  initialFocus?: InboxStreamQuickAction | null;
  onClose: () => void;
  onStreamSaved: (updated: StreamDetailDto) => void;
  onStreamRemoved?: (streamId: string, reason: "unpublished" | "deleted") => void;
}

type DeleteTarget = { kind: "stream"; item: StreamDetailDto } | { kind: "video"; streamId: string; item: StreamVideoDto } | { kind: "clip"; item: ClipDto } | { kind: "work"; item: WorkDto };

export function StreamEditorHost({ streamId, initialFocus, onClose, onStreamSaved, onStreamRemoved }: StreamEditorHostProps) {
  const [stream, setStream] = useState<StreamDetailDto | null>(null);
  const [works, setWorks] = useState<WorkDto[]>([]);
  const [tags, setTags] = useState<string[]>([...siteConfig.defaultStreamQuickTags]);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [picker, setPicker] = useState<{ stream: StreamDetailDto; query?: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [rebind, setRebind] = useState<WorkDto | null>(null);
  const [target, setTarget] = useState<DeleteTarget | null>(null);
  const [deleting, setDeleting] = useState(false);
  useEffect(() => {
    setPicker(null); setRebind(null); setTarget(null);
    if (!streamId) return;
    const controller = new AbortController();
    setStream(null); setError(null);
    void Promise.all([getStream(streamId), listWorks(), getStreamQuickTags().catch(() => ({ config: [...siteConfig.defaultStreamQuickTags] }))])
      .then(([value, allWorks, quickTags]) => {
        if (!controller.signal.aborted) { setStream(value); setWorks(allWorks); setTags(quickTags.config); }
      }).catch((err: unknown) => {
        if (!controller.signal.aborted && !isAbortError(err)) setError(extractErrorMessage(err));
      });
    return () => controller.abort();
  }, [streamId, retry]);
  const refresh = async (id: string, refreshWorks = false) => {
    const [value, allWorks] = await Promise.all([getStream(id), refreshWorks ? listWorks() : Promise.resolve(null)]);
    setStream(value);
    if (allWorks) setWorks(allWorks);
    onStreamSaved(value);
  };
  const confirmSelection = async (selection: WorkLookupPickerSelection) => {
    if (!picker) return;
    setSubmitting(true);
    try {
      const ids = [...selection.existingWorkIds];
      if (selection.newItems.length) {
        const result = await batchCreateWorks(selection.newItems);
        for (const work of [...result.created, ...result.existing]) if (!ids.includes(work.id)) ids.push(work.id);
      }
      for (const id of ids) await upsertStreamWork(picker.stream.id, id, {
        episodeEnd: ids.length === 1 ? selection.singleStreamProgress?.episodeEnd ?? null : null,
        progressNote: ids.length === 1 ? selection.singleStreamProgress?.progressNote ?? null : null,
        syncCurrentEpisode: true,
      });
      await refresh(picker.stream.id, true); setPicker(null); toast.success("已关联作品");
    } catch (err) { toast.error(extractErrorMessage(err)); } finally { setSubmitting(false); }
  };
  const manualCreate = async (input: CreateWorkInput, progress?: SingleStreamProgressInput) => {
    if (!picker) return;
    setSubmitting(true);
    try {
      const created = await createWork(input);
      const game = isGameCategory(created.category);
      await upsertStreamWork(picker.stream.id, created.id, { episodeEnd: game ? null : progress?.episodeEnd ?? null, progressNote: progress?.progressNote ?? null, syncCurrentEpisode: !game });
      await refresh(picker.stream.id, true); setPicker(null); toast.success(`已创建《${created.title}》并关联本场`);
    } catch (err) { toast.error(extractErrorMessage(err)); } finally { setSubmitting(false); }
  };
  const confirmDelete = async () => {
    if (!target || !stream || deleting) return;
    setDeleting(true);
    try {
      if (target.kind === "stream") {
        await deleteStream(target.item.id); setTarget(null); toast.success("已删除场次"); onStreamRemoved?.(target.item.id, "deleted"); onClose(); return;
      }
      if (target.kind === "video") await deleteStreamVideo(target.streamId, target.item.id);
      if (target.kind === "clip") await deleteAdminClip(target.item.id);
      if (target.kind === "work") await deleteWork(target.item.id);
      setTarget(null);
      await refresh(stream.id, target.kind === "work");
      toast.success("已删除");
    } catch (err) { toast.error(extractErrorMessage(err)); } finally { setDeleting(false); }
  };
  if (!streamId) return null;
  if (!stream || stream.id !== streamId) return <LoadModal open error={error} onClose={onClose} onRetry={() => setRetry((n) => n + 1)} />;
  return <>
    <EditStreamDialog stream={stream} initialFocus={initialFocus} quickTagOptions={tags} allWorks={works} onQuickTagOptionsChange={setTags} onClose={onClose}
      onStreamReplaced={(value) => { setStream(value); if (value.status === "published") onStreamSaved(value); }}
      onStreamStatusChanged={(value, previous, closeAfter) => {
        setStream(value); toast.success("场次状态已更新");
        if (previous === "published" && value.status !== "published") { onStreamRemoved?.(value.id, "unpublished"); onClose(); }
        else { if (value.status === "published") onStreamSaved(value); if (closeAfter) onClose(); }
      }}
      onRequestDeleteStream={(item) => setTarget({ kind: "stream", item })}
      onRequestDeleteVideo={(id, item) => setTarget({ kind: "video", streamId: id, item })}
      onRequestDeleteClip={(_id, item) => setTarget({ kind: "clip", item })}
      onRequestRebindWork={setRebind}
      onRequestDeleteWork={(item) => setTarget({ kind: "work", item })}
      onOpenExternalWorkPicker={(item, query) => setPicker({ stream: item, query })} />
    <AdminModal open={Boolean(picker)} onClose={() => { if (!submitting) setPicker(null); }} title="关联作品" subtitle="检索外部目录或手动创建作品并关联至本场。" size="lg" bodyClassName="flex flex-col">
      {picker && <WorkLookupPicker mode="stream" initialQuery={picker.query} linkedWorkIds={new Set(picker.stream.works.map((w) => w.workId))} submitting={submitting} onConfirmSelection={confirmSelection} onManualCreate={manualCreate} onCancel={() => setPicker(null)} />}
    </AdminModal>
    <WorkRebindSourceModal work={rebind} onClose={() => setRebind(null)} onUpdated={() => { setRebind(null); toast.success("已更新作品来源"); void refresh(stream.id, true).catch((err: unknown) => toast.error(extractErrorMessage(err))); }} />
    <AdminConfirmDialog open={Boolean(target)} onOpenChange={(open) => { if (!open && !deleting) setTarget(null); }} title={target?.kind === "stream" ? "确认删除直播场次？" : target?.kind === "video" ? "确认删除录播源？" : target?.kind === "work" ? "确认删除误建作品？" : "确认删除切片？"} description={target?.kind === "work" ? "将永久删除作品并解除所有场次与切片关联，此操作不可撤销。" : "此操作不可撤销，请确认删除。"} confirmLabel="确认删除" variant="destructive" busy={deleting} onConfirm={confirmDelete} />
  </>;
}
