import { useRef, useState, type FormEvent } from "react";
import { Loader2, ScanSearch } from "lucide-react";
import type { IncompleteVideoCandidateDto, IncompleteVideoScanResponse } from "@/shared/types";
import {
  batchMarkIncompleteVideos,
  scanIncompleteVideos,
  type ScanIncompleteVideosParams,
} from "@/web/api/admin";
import { Badge, Button, Checkbox, Input, toast } from "@/web/components/ui";
import { useProgressiveReveal } from "@/web/hooks/useInViewLoad";
import { extractErrorMessage, formatDurationPadded } from "./adminUtils";

interface ScanCandidate {
  candidate: IncompleteVideoCandidateDto;
  selected: boolean;
  note: string;
}

interface ScanResult {
  id: number;
  response: IncompleteVideoScanResponse;
  options: ScanIncompleteVideosParams;
  rows: ScanCandidate[];
}

export function IncompleteVideoScanPanel() {
  const [includeAlreadyMarked, setIncludeAlreadyMarked] = useState(false);
  const [result, setResult] = useState<ScanResult | null>(null);
  const [busy, setBusy] = useState<"scan" | "mark" | null>(null);
  const scanId = useRef(0);
  const { visibleCount, hasMore, showMore, sentinelRef } = useProgressiveReveal({
    total: result?.rows.length ?? 0,
    resetKey: String(result?.id ?? 0),
  });
  const selectedRows = result?.rows.filter((row) => row.selected) ?? [];

  const runScan = async (options: ScanIncompleteVideosParams) => {
    const response = await scanIncompleteVideos(options);
    setResult({
      id: ++scanId.current,
      response,
      options,
      rows: response.candidates.map((candidate) => ({
        candidate,
        selected: !candidate.alreadyMarkedIncomplete,
        note: candidate.suggestedNote,
      })),
    });
  };

  const handleScan = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    const options = {
      minRatio: Number(fields.get("ratio")) / 100,
      minGapSec: Math.round(Number(fields.get("gapMinutes")) * 60),
      maxStreamDurationSec: Math.round(Number(fields.get("maxHours")) * 3600),
      includeAlreadyMarked,
    };
    setBusy("scan");
    try {
      await runScan(options);
    } catch (error) {
      toast.error(extractErrorMessage(error));
    } finally {
      setBusy(null);
    }
  };

  const handleBatchMark = async () => {
    if (!result || !selectedRows.length || busy) return;
    setBusy("mark");
    try {
      const { updatedCount } = await batchMarkIncompleteVideos({
        items: selectedRows.map(({ candidate, note }) => ({
          videoIds: candidate.videoIds,
          isIncomplete: true,
          incompleteNote: note.trim() || null,
        })),
      });
      toast.success(`已更新 ${updatedCount} 条录播的完整性标记`);
      setResult(null);
      try {
        await runScan(result.options);
      } catch (error) {
        toast.error(`刷新体检结果失败：${extractErrorMessage(error)}`);
      }
    } catch (error) {
      toast.error(extractErrorMessage(error));
    } finally {
      setBusy(null);
    }
  };

  const updateRows = (update: (row: ScanCandidate, index: number) => ScanCandidate) => {
    setResult((current) => current && { ...current, rows: current.rows.map(update) });
  };

  return (
    <section className="mt-4 space-y-4 rounded-card border border-line bg-surface p-5">
      <h2 id="incomplete-scan-title" className="text-sm font-semibold text-ink">历史录播不全体检</h2>
      <form aria-labelledby="incomplete-scan-title" onSubmit={handleScan} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="space-y-1 text-xs text-ink-secondary">
            <span className="block">最低时长占比（%）</span>
            <Input name="ratio" type="number" min={10} max={99} step="any" defaultValue={85} required disabled={busy !== null} />
          </label>
          <label className="space-y-1 text-xs text-ink-secondary">
            <span className="block">最小时长差（分钟）</span>
            <Input name="gapMinutes" type="number" min={1} max={120} step="any" defaultValue={15} required disabled={busy !== null} />
          </label>
          <label className="space-y-1 text-xs text-ink-secondary">
            <span className="block">直播时长上限（小时）</span>
            <Input name="maxHours" type="number" min={0} step="any" defaultValue={12} disabled={busy !== null} aria-describedby="incomplete-scan-max-help" />
            <span id="incomplete-scan-max-help" className="block text-ink-muted">填 0 或留空不限。仅影响时长判断。</span>
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={busy !== null}>
            {busy === "scan" ? <Loader2 className="animate-spin" aria-hidden="true" /> : <ScanSearch aria-hidden="true" />}
            开始体检扫描
          </Button>
          <div className="flex items-center gap-2 text-xs text-ink-secondary">
            <Checkbox
              id="incomplete-scan-include-marked"
              checked={includeAlreadyMarked}
              onCheckedChange={(checked) => setIncludeAlreadyMarked(checked === true)}
              disabled={busy !== null}
            />
            <label htmlFor="incomplete-scan-include-marked">包含已标记不全的源</label>
          </div>
        </div>
      </form>

      <div role="status" className="text-sm text-ink-secondary tabular-nums">
        {result && `共扫描 ${result.response.scannedStreams} 场 / ${result.response.scannedGroups} 组，命中 ${result.rows.length} 组候选。`}
        {busy === "mark" && !result && "正在刷新体检结果…"}
      </div>
      {result && result.rows.length > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" size="sm" disabled={busy !== null || selectedRows.length === result.rows.length} onClick={() => updateRows((row) => ({ ...row, selected: true }))}>
              全选
            </Button>
            <Button type="button" variant="outline" size="sm" disabled={busy !== null || !selectedRows.length} onClick={() => updateRows((row) => ({ ...row, selected: false }))}>
              取消全选
            </Button>
            <Button type="button" size="sm" disabled={busy !== null || !selectedRows.length} onClick={() => void handleBatchMark()}>
              {busy === "mark" && <Loader2 className="animate-spin" aria-hidden="true" />}
              批量标记为录播不全（已选 {selectedRows.length} 组）
            </Button>
          </div>
          <ul className="divide-y divide-line rounded-lg border border-line">
            {result.rows.slice(0, visibleCount).map(({ candidate, selected, note }, index) => {
              const labelId = `incomplete-candidate-${index}`;
              return (
                <li key={candidate.videoIds[0]} className="flex items-start gap-3 px-3 py-3">
                  <Checkbox
                    aria-labelledby={labelId}
                    className="mt-0.5"
                    checked={selected}
                    disabled={busy !== null}
                    onCheckedChange={(checked) => updateRows((row, rowIndex) =>
                      rowIndex === index ? { ...row, selected: checked === true } : row)}
                  />
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="space-y-0.5">
                      <p id={labelId} className="break-words text-sm font-medium text-ink">
                        <time className="mr-2 tabular-nums text-ink-secondary" dateTime={candidate.streamDate}>{candidate.streamDate}</time>
                        {candidate.streamTitle || "未命名直播"} · {candidate.uploaderName || "未知 UP 主"}
                      </p>
                      <p className="text-xs tabular-nums text-ink-secondary">
                        录播 {formatDurationPadded(candidate.totalVideoDurationSec) ?? "未知"} / 直播 {formatDurationPadded(candidate.streamDurationSec) ?? "未知"}
                        {candidate.coverageRatio !== null && `（${Math.round(candidate.coverageRatio * 100)}%）`}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {candidate.alreadyMarkedIncomplete && <Badge variant="warn">已标记录播不全</Badge>}
                      {candidate.reasons.map((reason) => <Badge key={reason} className="max-w-full whitespace-normal break-words">{reason}</Badge>)}
                    </div>
                    <label className="block space-y-1 text-xs text-ink-secondary">
                      <span className="block">不全说明</span>
                      <Input
                        value={note}
                        disabled={busy !== null}
                        aria-describedby={labelId}
                        onChange={(event) => {
                          const nextNote = event.target.value;
                          updateRows((row, rowIndex) => rowIndex === index ? { ...row, note: nextNote } : row);
                        }}
                      />
                    </label>
                  </div>
                </li>
              );
            })}
          </ul>
          {hasMore && (
            <div ref={sentinelRef} className="flex justify-center">
              <Button type="button" variant="outline" size="sm" onClick={showMore}>
                显示更多（剩余 {result.rows.length - visibleCount} 组）
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
