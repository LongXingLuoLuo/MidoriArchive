import { CLIPS_ENABLED } from "@/shared/features";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Check, ChevronDown, MoreHorizontal, Pencil } from "lucide-react";
import { getWorkStatusLabel } from "@/config/site.config";
import { getAllowedWorkStatuses, isGameCategory, type WorkDto } from "@/shared/types";
import { updateWork, type UpdateWorkInput } from "@/web/api/admin";
import { Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, Input, Popover, PopoverContent, PopoverTrigger, toast } from "@/web/components/ui";
import { useAdminEditMode } from "@/web/contexts/AdminHeaderContext";
import type { WorkEditorMode } from "./FrontendAdminEditors";

const WorkEditorHost = lazy(() => import("@/web/components/admin/FrontendAdminEditors").then((m) => ({ default: m.WorkEditorHost })));
const StreamEditorHost = lazy(() => import("@/web/components/admin/FrontendAdminEditors").then((m) => ({ default: m.StreamEditorHost })));

export interface FrontendWorkEditorCallbacks {
  onWorkUpdated: (updated: WorkDto) => void;
  onStructuralChange?: () => void;
}

export function useFrontendWorkEditors(callbacks: FrontendWorkEditorCallbacks) {
  const { canEdit } = useAdminEditMode();
  const [workEditor, setWorkEditor] = useState<{ id: string; mode: WorkEditorMode } | null>(null);
  const [streamId, setStreamId] = useState<string | null>(null);
  return {
    openWork: (id: string, mode: WorkEditorMode) => { if (canEdit && (CLIPS_ENABLED || mode !== "clips")) setWorkEditor({ id, mode }); },
    openStream: (id: string) => { if (canEdit) setStreamId(id); },
    hosts: canEdit ? <Suspense fallback={null}>
      {workEditor && <WorkEditorHost workId={workEditor.id} mode={workEditor.mode} onClose={() => setWorkEditor(null)} onWorkUpdated={callbacks.onWorkUpdated} onClipsChanged={() => callbacks.onStructuralChange?.()} />}
      {streamId && <StreamEditorHost streamId={streamId} onClose={() => setStreamId(null)} onStreamSaved={() => callbacks.onStructuralChange?.()} onStreamRemoved={() => callbacks.onStructuralChange?.()} />}
    </Suspense> : null,
  };
}

type EditProps = { work: WorkDto; onWorkUpdated: (updated: WorkDto) => void; onOpen: (id: string, mode: WorkEditorMode) => void };
const modes: { mode: WorkEditorMode; label: string }[] = [
  { mode: "rebind", label: "换源重绑" },
  { mode: "artwork", label: "更换封面 / 海报" },
  { mode: "reclassify", label: "调整分类与状态" },
  { mode: "manual", label: "编辑全部字段" },
  { mode: "clips", label: "管理切片" },
];

export function WorkEditMenu({ work, onOpen, compact = false }: Pick<EditProps, "work" | "onOpen"> & { compact?: boolean }) {
  const { canEdit } = useAdminEditMode();
  if (!canEdit) return null;
  return <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <Button variant="ghost" size={compact ? "icon" : "sm"} className={compact ? "size-7" : "h-8"} aria-label={`编辑作品：${work.title}`}>
        {compact ? <MoreHorizontal className="size-4" /> : <><Pencil className="size-3.5" /><span>编辑作品</span><ChevronDown className="size-3" /></>}
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="z-[70]">
      {modes.filter(({ mode }) => CLIPS_ENABLED || mode !== "clips").map(({ mode, label }) => <DropdownMenuItem key={mode} onSelect={() => onOpen(work.id, mode)}>{label}</DropdownMenuItem>)}
    </DropdownMenuContent>
  </DropdownMenu>;
}

export function WorkQuickControls({ work, onWorkUpdated, onOpen, detail = false }: EditProps & { detail?: boolean }) {
  const { canEdit, editMode } = useAdminEditMode();
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [episode, setEpisode] = useState(String(work.currentEpisode ?? ""));
  const [summary, setSummary] = useState(work.progressSummary ?? "");
  const [popoverOpen, setPopoverOpen] = useState(false);
  useEffect(() => setEpisode(String(work.currentEpisode ?? "")), [work.id, work.currentEpisode]);
  useEffect(() => setSummary(work.progressSummary ?? ""), [work.id, work.progressSummary]);
  const save = async (patch: UpdateWorkInput) => {
    if (!canEdit || busyRef.current) return false;
    busyRef.current = true; setBusy(true);
    try {
      const updated = await updateWork(work.id, patch);
      onWorkUpdated(updated);
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "保存失败，请重试");
      return false;
    } finally { busyRef.current = false; setBusy(false); }
  };
  if (!canEdit || !editMode) return null;
  const commitEpisode = () => {
    const value = episode.trim();
    const parsed = value === "" ? null : Number(value);
    if (parsed !== null && (!Number.isSafeInteger(parsed) || parsed < 0)) {
      toast.error("已看集数需为非负整数"); setEpisode(String(work.currentEpisode ?? "")); return;
    }
    if (parsed !== work.currentEpisode) void save({ currentEpisode: parsed });
  };
  return <div className="flex flex-wrap items-center gap-1.5">
    <DropdownMenu>
      <DropdownMenuTrigger asChild><Button variant="secondary" size="sm" disabled={busy} aria-label={`切换《${work.title}》状态`}>{getWorkStatusLabel(work.status, work.category)}<ChevronDown className="size-3" /></Button></DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="z-[70]">
        {getAllowedWorkStatuses(work.category).map((status) => <DropdownMenuItem key={status} onSelect={() => { if (status !== work.status) void save({ status }); }}>
          <span className="flex-1">{getWorkStatusLabel(status, work.category)}</span>{status === work.status && <Check className="size-3.5" />}
        </DropdownMenuItem>)}
      </DropdownMenuContent>
    </DropdownMenu>
    {isGameCategory(work.category) ? <Popover open={popoverOpen} onOpenChange={(open) => { setPopoverOpen(open); if (open) setSummary(work.progressSummary ?? ""); }}>
      <PopoverTrigger asChild><Button variant="outline" size="sm" disabled={busy}>进度</Button></PopoverTrigger>
      <PopoverContent align="start" className="z-[70] space-y-2">
        <label className="block text-xs font-medium text-ink-secondary" htmlFor={`summary-${detail ? "detail-" : ""}${work.id}`}>游戏进度摘要</label>
        <Input id={`summary-${detail ? "detail-" : ""}${work.id}`} value={summary} onChange={(event) => setSummary(event.target.value)} placeholder="添加进度备注" />
        <div className="flex justify-end"><Button size="sm" disabled={busy} onClick={() => void save({ progressSummary: summary.trim() || null }).then((ok) => { if (ok) setPopoverOpen(false); })}>保存</Button></div>
      </PopoverContent>
    </Popover> : detail ? <div className="flex items-center gap-1">
      <Button variant="outline" size="sm" disabled={busy || (work.currentEpisode ?? 0) <= 0} aria-label="减少已看集数" onClick={() => void save({ currentEpisode: Math.max(0, (work.currentEpisode ?? 0) - 1) })}>−1</Button>
      <Input type="number" min={0} step={1} aria-label="已看集数" value={episode} disabled={busy} onChange={(event) => setEpisode(event.target.value)} onBlur={commitEpisode} onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} className="h-7 w-16 text-center tabular-nums" />
      <Button variant="outline" size="sm" disabled={busy} aria-label="增加已看集数" onClick={() => void save({ currentEpisode: (work.currentEpisode ?? 0) + 1 })}>+1</Button>
    </div> : <Button variant="outline" size="sm" disabled={busy} onClick={() => void save({ currentEpisode: (work.currentEpisode ?? 0) + 1 })}>+1 集</Button>}
    {!detail && <WorkEditMenu work={work} onOpen={onOpen} compact />}
  </div>;
}
