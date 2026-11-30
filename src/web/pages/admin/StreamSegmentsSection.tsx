import { useEffect, useMemo, useState, type FormEvent } from "react";
import { buildBilibiliUrl, formatSeconds } from "@/shared/bilibili";
import { parseTimelineText } from "@/shared/timelineParser";
import type {
  SegmentDto,
  SegmentType,
  StreamWorkDto,
  TimelineParseResult,
  VideoSourceDto,
  WorkDto,
} from "@/shared/types";
import {
  createSegment,
  deleteSegment,
  importStreamSegments,
  parseTimelineServer,
  updateSegment,
} from "@/web/api/admin";
import { AdminModal } from "@/web/pages/admin/AdminModal";
import {
  SEGMENT_TYPES,
  extractErrorMessage,
  getSegmentTypeLabel,
  getWorkCategoryLabel,
  parseTimecodeToSeconds,
  sortSegmentsList,
} from "@/web/pages/admin/adminUtils";

interface StreamSegmentsSectionProps {
  streamId: string;
  activeSource: VideoSourceDto | null;
  segments: SegmentDto[];
  streamWorks: StreamWorkDto[];
  allWorks: WorkDto[];
  onSegmentsChange: () => Promise<void>;
  onRequestAddSource: () => void;
}

interface SegmentFormState {
  pageNum: string;
  startText: string;
  endText: string;
  segmentType: SegmentType | "";
  title: string;
  workId: string;
}

const EMPTY_SEGMENT_FORM: SegmentFormState = {
  pageNum: "1",
  startText: "00:00",
  endText: "",
  segmentType: "",
  title: "",
  workId: "",
};

const SAMPLE_TIMELINE = `[P1]
00:00 开场打招呼
00:12:30 杂谈：本周排期与生活分享
00:45:10 - 01:58:00 正片：主线流程实况
[P2]
00:05:20 读 SC 互动答谢
01:10:00 下播道别`;

function segmentToForm(seg: SegmentDto): SegmentFormState {
  return {
    pageNum: String(seg.pageNum),
    startText: formatSeconds(seg.startSec),
    endText: seg.endSec !== null ? formatSeconds(seg.endSec) : "",
    segmentType: seg.segmentType ?? "",
    title: seg.title,
    workId: seg.workId ?? "",
  };
}

export function StreamSegmentsSection({
  streamId,
  activeSource,
  segments,
  streamWorks,
  allWorks,
  onSegmentsChange,
  onRequestAddSource,
}: StreamSegmentsSectionProps) {
  const workMap = useMemo(() => {
    const map = new Map<string, WorkDto>();
    for (const w of allWorks) map.set(w.id, w);
    for (const sw of streamWorks) map.set(sw.workId, sw.work);
    return map;
  }, [allWorks, streamWorks]);

  const linkedWorkIds = useMemo(
    () => new Set(streamWorks.map((sw) => sw.workId)),
    [streamWorks],
  );
  const otherWorks = useMemo(
    () => allWorks.filter((w) => !linkedWorkIds.has(w.id)),
    [allWorks, linkedWorkIds],
  );

  const activeSegments = useMemo(() => {
    if (!activeSource) return [];
    return sortSegmentsList(
      segments.filter((s) => s.sourceId === activeSource.id),
    );
  }, [segments, activeSource]);

  const [sectionError, setSectionError] = useState<string | null>(null);
  const [sectionNotice, setSectionNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // 单条节点新增 / 编辑弹窗状态
  const [segmentModalMode, setSegmentModalMode] = useState<
    "closed" | "create" | "edit"
  >("closed");
  const [editingSegmentId, setEditingSegmentId] = useState<string | null>(null);
  const [segForm, setSegForm] = useState<SegmentFormState>(EMPTY_SEGMENT_FORM);
  const [savingSeg, setSavingSeg] = useState(false);
  const [segFormError, setSegFormError] = useState<string | null>(null);

  // 课代表批量导入弹窗状态
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [rawText, setRawText] = useState("");
  const [importDefaultPage, setImportDefaultPage] = useState("1");
  const [importDefaultType, setImportDefaultType] = useState<SegmentType | "">(
    "",
  );
  const [importMode, setImportMode] = useState<"append" | "replace">("append");
  const [serverPreview, setServerPreview] =
    useState<TimelineParseResult | null>(null);
  const [parsingServer, setParsingServer] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  useEffect(() => {
    setServerPreview(null);
  }, [rawText, importDefaultPage, importDefaultType]);

  const localPreview = useMemo<TimelineParseResult>(() => {
    if (!rawText.trim()) return { segments: [], warnings: [] };
    const pageNum = Number(importDefaultPage);
    return parseTimelineText(rawText, {
      defaultPageNum:
        Number.isSafeInteger(pageNum) && pageNum >= 1 ? pageNum : 1,
      defaultSegmentType: importDefaultType || null,
    });
  }, [rawText, importDefaultPage, importDefaultType]);

  const activePreview = serverPreview ?? localPreview;

  const openCreateSegment = () => {
    if (!activeSource) return;
    setSegmentModalMode("create");
    setEditingSegmentId(null);
    setSegForm({
      ...EMPTY_SEGMENT_FORM,
      workId: streamWorks.length === 1 ? streamWorks[0].workId : "",
    });
    setSegFormError(null);
  };

  const openEditSegment = (seg: SegmentDto) => {
    setSegmentModalMode("edit");
    setEditingSegmentId(seg.id);
    setSegForm(segmentToForm(seg));
    setSegFormError(null);
  };

  const closeSegmentModal = () => {
    if (savingSeg) return;
    setSegmentModalMode("closed");
    setEditingSegmentId(null);
    setSegFormError(null);
  };

  const openImportModal = () => {
    if (!activeSource) return;
    setImportError(null);
    setImportModalOpen(true);
  };

  const closeImportModal = () => {
    if (importing) return;
    setImportModalOpen(false);
    setImportError(null);
  };

  const handleSegmentSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeSource) return;

    const trimmedTitle = segForm.title.trim();
    if (!trimmedTitle) {
      setSegFormError("请填写时间轴节点标题");
      return;
    }
    const pageNum = Number(segForm.pageNum);
    if (!Number.isSafeInteger(pageNum) || pageNum < 1) {
      setSegFormError("分 P 编号需为正整数");
      return;
    }
    const startSec = parseTimecodeToSeconds(segForm.startText);
    if (startSec === null) {
      setSegFormError("起始时间格式无效（支持 MM:SS、HH:MM:SS 或纯秒数）");
      return;
    }
    let endSec: number | null = null;
    if (segForm.endText.trim()) {
      endSec = parseTimecodeToSeconds(segForm.endText);
      if (endSec === null) {
        setSegFormError("结束时间格式无效（支持 MM:SS、HH:MM:SS 或纯秒数）");
        return;
      }
      if (endSec <= startSec) {
        setSegFormError("结束时间需晚于起始时间");
        return;
      }
    }

    setSavingSeg(true);
    setSegFormError(null);
    setSectionNotice(null);
    try {
      const payload = {
        sourceId: activeSource.id,
        workId: segForm.workId || null,
        segmentType: (segForm.segmentType || null) as SegmentType | null,
        title: trimmedTitle,
        pageNum,
        startSec,
        endSec,
      };
      if (segmentModalMode === "edit" && editingSegmentId) {
        await updateSegment(editingSegmentId, payload);
        setSectionNotice(`已更新节点「${trimmedTitle}」。`);
      } else {
        await createSegment(streamId, payload);
        setSectionNotice(`已新增节点「${trimmedTitle}」（已自动按时间排序）。`);
      }
      closeSegmentModal();
      await onSegmentsChange();
    } catch (err) {
      setSegFormError(extractErrorMessage(err));
    } finally {
      setSavingSeg(false);
    }
  };

  const handleDeleteSegment = async (seg: SegmentDto) => {
    setBusyId(seg.id);
    setSectionError(null);
    setSectionNotice(null);
    try {
      await deleteSegment(seg.id);
      setConfirmDeleteId(null);
      setSectionNotice(`已删除节点「${seg.title}」。`);
      await onSegmentsChange();
    } catch (err) {
      setSectionError(extractErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleServerValidate = async () => {
    if (!rawText.trim()) {
      setImportError("请先粘贴课代表时间轴文本");
      return;
    }
    const pageNum = Number(importDefaultPage);
    setParsingServer(true);
    setImportError(null);
    try {
      const result = await parseTimelineServer({
        rawText,
        defaultPageNum:
          Number.isSafeInteger(pageNum) && pageNum >= 1 ? pageNum : 1,
        defaultSegmentType: importDefaultType || null,
      });
      setServerPreview(result);
    } catch (err) {
      setImportError(extractErrorMessage(err));
    } finally {
      setParsingServer(false);
    }
  };

  const handleImportConfirm = async () => {
    if (!activeSource) return;
    if (!rawText.trim()) {
      setImportError("请先粘贴课代表时间轴文本");
      return;
    }
    const pageNum = Number(importDefaultPage);
    setImporting(true);
    setImportError(null);
    setSectionNotice(null);
    try {
      const res = await importStreamSegments(streamId, {
        rawText,
        sourceId: activeSource.id,
        defaultPageNum:
          Number.isSafeInteger(pageNum) && pageNum >= 1 ? pageNum : 1,
        defaultSegmentType: importDefaultType || null,
        mode: importMode,
      });
      setRawText("");
      setServerPreview(null);
      setImportModalOpen(false);
      setSectionNotice(
        `已向 ${activeSource.bvid} ${importMode === "replace" ? "替换" : "追加"}导入 ${res.importedCount} 条时间轴节点${
          res.warnings.length > 0
            ? `（跳过 ${res.warnings.length} 行异常）`
            : ""
        }。`,
      );
      await onSegmentsChange();
    } catch (err) {
      setImportError(extractErrorMessage(err));
    } finally {
      setImporting(false);
    }
  };

  if (!activeSource) {
    return (
      <div className="border-t border-line pt-5">
        <div className="ui-panel p-6 text-center space-y-2.5">
          <p className="text-sm font-medium text-ink">
            请先添加一个录播源，再录入对应的时间轴
          </p>
          <p className="text-xs text-ink-muted max-w-md mx-auto">
            每个录播源拥有独立精确的时间轴，切换上方录播源卡片即可分别编校，互不干扰。
          </p>
          <div className="pt-1">
            <button
              type="button"
              onClick={onRequestAddSource}
              className="ui-btn-primary ui-btn-sm"
            >
              + 添加录播源
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="border-t border-line pt-5 space-y-4">
      {/* 当前源时间轴顶部栏 */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3
              id="stream-segments-heading"
              className="text-base font-semibold ui-display-heading"
            >
              时间轴节点
            </h3>
            <span className="ui-timestamp">{activeSource.bvid}</span>
            <span className="ui-badge font-mono">
              {activeSegments.length} 条节点
            </span>
          </div>
          <p className="text-xs text-ink-muted truncate">
            当前绑定：{activeSource.uploaderName} · {activeSource.title}（自动按分 P 与起始时间升序排列）
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={openImportModal}
            className="ui-btn-secondary ui-btn-sm"
          >
            课代表批量导入
          </button>
          <button
            type="button"
            onClick={openCreateSegment}
            className="ui-btn-primary ui-btn-sm"
          >
            + 新增单条节点
          </button>
        </div>
      </div>

      {sectionNotice && (
        <div
          role="status"
          className="ui-alert-ok flex items-center justify-between gap-2"
        >
          <span>{sectionNotice}</span>
          <button
            type="button"
            onClick={() => setSectionNotice(null)}
            className="text-xs underline cursor-pointer shrink-0"
          >
            关闭
          </button>
        </div>
      )}

      {sectionError && (
        <div role="alert" className="ui-alert-danger">
          {sectionError}
        </div>
      )}

      {/* 当前选中录播源的时间轴列表 */}
      {activeSegments.length === 0 ? (
        <div className="ui-panel p-6 text-center space-y-2.5">
          <p className="text-sm font-medium text-ink">
            录播源 {activeSource.bvid} 暂无时间轴节点
          </p>
          <p className="text-xs text-ink-muted">
            点击「课代表批量导入」直接粘贴评论区时间轴，或点「+ 新增单条节点」手工录入。
          </p>
          <div className="pt-1 flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={openImportModal}
              className="ui-btn-secondary ui-btn-sm"
            >
              课代表批量导入
            </button>
            <button
              type="button"
              onClick={openCreateSegment}
              className="ui-btn-primary ui-btn-sm"
            >
              + 新增单条节点
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          {activeSegments.map((seg) => {
            const isBusy = busyId === seg.id;
            const isConfirming = confirmDeleteId === seg.id;
            const linkedWork = seg.workId ? workMap.get(seg.workId) : null;

            let jumpHref: string | null = null;
            try {
              jumpHref = buildBilibiliUrl(activeSource.bvid, {
                pageNum: seg.pageNum,
                startSec: seg.startSec,
              });
            } catch {
              jumpHref = null;
            }

            return (
              <div
                key={seg.id}
                className="ui-panel px-4 py-3 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="ui-timestamp">
                      P{seg.pageNum} {formatSeconds(seg.startSec)}
                      {seg.endSec !== null
                        ? `–${formatSeconds(seg.endSec)}`
                        : ""}
                    </span>
                    {seg.segmentType && (
                      <span className="ui-badge ui-badge-accent">
                        {getSegmentTypeLabel(seg.segmentType)}
                      </span>
                    )}
                    <span className="text-sm font-medium text-ink break-words">
                      {seg.title}
                    </span>
                    {linkedWork && (
                      <span className="ui-badge ui-badge-ok">
                        《{linkedWork.title}》
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {jumpHref && (
                    <a
                      href={jumpHref}
                      target="_blank"
                      rel="noreferrer"
                      className="ui-btn-secondary ui-btn-sm"
                    >
                      空降 ↗
                    </a>
                  )}
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => openEditSegment(seg)}
                    className="ui-btn-secondary ui-btn-sm"
                  >
                    编辑
                  </button>
                  {isConfirming ? (
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDeleteSegment(seg)}
                        className="ui-btn-danger ui-btn-sm"
                      >
                        {isBusy ? "..." : "确认"}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmDeleteId(null)}
                        className="ui-btn-ghost ui-btn-sm"
                      >
                        取消
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setConfirmDeleteId(seg.id)}
                      className="ui-btn-ghost ui-btn-sm text-status-danger"
                    >
                      删除
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 单条节点新增 / 编辑弹窗 */}
      <AdminModal
        open={segmentModalMode !== "closed"}
        onClose={closeSegmentModal}
        title={segmentModalMode === "edit" ? "编辑时间轴节点" : "新增时间轴节点"}
        subtitle={`绑定录播源：${activeSource.bvid} · ${activeSource.uploaderName}（保存后自动按分 P 与起始时间排序）`}
        size="md"
        footer={
          <>
            <button
              type="button"
              onClick={closeSegmentModal}
              disabled={savingSeg}
              className="ui-btn-ghost"
            >
              取消
            </button>
            <button
              type="submit"
              form="segment-modal-form"
              disabled={savingSeg}
              className="ui-btn-primary"
            >
              {savingSeg
                ? "保存中..."
                : segmentModalMode === "edit"
                  ? "保存修改"
                  : "确认新增节点"}
            </button>
          </>
        }
      >
        <form
          id="segment-modal-form"
          onSubmit={handleSegmentSubmit}
          className="space-y-4"
        >
          {segFormError && (
            <div role="alert" className="ui-alert-danger">
              {segFormError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
            <div className="sm:col-span-2">
              <label htmlFor="seg-page" className="ui-label">
                分 P *
              </label>
              <input
                id="seg-page"
                type="number"
                min={1}
                required
                value={segForm.pageNum}
                onChange={(e) =>
                  setSegForm((prev) => ({ ...prev, pageNum: e.target.value }))
                }
                className="ui-input font-mono"
              />
            </div>

            <div className="sm:col-span-3">
              <label htmlFor="seg-start" className="ui-label">
                起始时间 *
              </label>
              <input
                id="seg-start"
                type="text"
                required
                placeholder="00:14:20"
                value={segForm.startText}
                onChange={(e) =>
                  setSegForm((prev) => ({ ...prev, startText: e.target.value }))
                }
                className="ui-input font-mono"
              />
            </div>

            <div className="sm:col-span-3">
              <label htmlFor="seg-end" className="ui-label">
                结束时间（选填）
              </label>
              <input
                id="seg-end"
                type="text"
                placeholder="01:12:30"
                value={segForm.endText}
                onChange={(e) =>
                  setSegForm((prev) => ({ ...prev, endText: e.target.value }))
                }
                className="ui-input font-mono"
              />
            </div>

            <div className="sm:col-span-4">
              <label htmlFor="seg-type" className="ui-label">
                段落分类（选填）
              </label>
              <select
                id="seg-type"
                value={segForm.segmentType}
                onChange={(e) =>
                  setSegForm((prev) => ({
                    ...prev,
                    segmentType: e.target.value as SegmentType | "",
                  }))
                }
                className="ui-select"
              >
                <option value="">不指定</option>
                {SEGMENT_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {getSegmentTypeLabel(type)}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-12">
              <label htmlFor="seg-title" className="ui-label">
                节点标题 / 内容描述 *
              </label>
              <input
                id="seg-title"
                type="text"
                required
                autoFocus
                placeholder="例如：一起看第 4 集 · 片尾伏笔复盘"
                value={segForm.title}
                onChange={(e) =>
                  setSegForm((prev) => ({ ...prev, title: e.target.value }))
                }
                className="ui-input"
              />
            </div>

            <div className="sm:col-span-12">
              <label htmlFor="seg-work" className="ui-label">
                关联作品档案（选填 · 本场已关联作品置顶）
              </label>
              <select
                id="seg-work"
                value={segForm.workId}
                onChange={(e) =>
                  setSegForm((prev) => ({ ...prev, workId: e.target.value }))
                }
                className="ui-select"
              >
                <option value="">不关联作品</option>
                {streamWorks.length > 0 && (
                  <optgroup label="本场已关联作品">
                    {streamWorks.map((sw) => (
                      <option key={sw.workId} value={sw.workId}>
                        [{getWorkCategoryLabel(sw.work.category)}]{" "}
                        {sw.work.title}
                      </option>
                    ))}
                  </optgroup>
                )}
                {otherWorks.length > 0 && (
                  <optgroup label="全部作品库">
                    {otherWorks.map((work) => (
                      <option key={work.id} value={work.id}>
                        [{getWorkCategoryLabel(work.category)}] {work.title}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </div>
          </div>
        </form>
      </AdminModal>

      {/* 课代表批量导入弹窗 */}
      <AdminModal
        open={importModalOpen}
        onClose={closeImportModal}
        title="课代表时间轴批量导入"
        subtitle={`自动强绑定至当前选中录播源：${activeSource.bvid} · ${activeSource.uploaderName}`}
        size="lg"
        footer={
          <>
            <button
              type="button"
              onClick={closeImportModal}
              disabled={importing}
              className="ui-btn-ghost"
            >
              取消
            </button>
            <button
              type="button"
              disabled={importing || parsingServer || !rawText.trim()}
              onClick={() => void handleServerValidate()}
              className="ui-btn-secondary"
            >
              {parsingServer ? "校验中..." : "服务端校验"}
            </button>
            <button
              type="button"
              disabled={
                importing || activePreview.segments.length === 0
              }
              onClick={() => void handleImportConfirm()}
              className="ui-btn-primary"
            >
              {importing
                ? "导入中..."
                : `确认${importMode === "replace" ? "替换" : "追加"}导入 ${activePreview.segments.length} 条`}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          {importError && (
            <div role="alert" className="ui-alert-danger">
              {importError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
            <div className="sm:col-span-3">
              <label htmlFor="imp-default-page" className="ui-label">
                默认分 P
              </label>
              <input
                id="imp-default-page"
                type="number"
                min={1}
                value={importDefaultPage}
                onChange={(e) => setImportDefaultPage(e.target.value)}
                className="ui-input font-mono"
              />
            </div>

            <div className="sm:col-span-4">
              <label htmlFor="imp-default-type" className="ui-label">
                默认段落分类（无法推断时）
              </label>
              <select
                id="imp-default-type"
                value={importDefaultType}
                onChange={(e) =>
                  setImportDefaultType(e.target.value as SegmentType | "")
                }
                className="ui-select"
              >
                <option value="">不指定（留空）</option>
                {SEGMENT_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {getSegmentTypeLabel(type)}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-5">
              <label htmlFor="imp-mode" className="ui-label">
                导入模式
              </label>
              <select
                id="imp-mode"
                value={importMode}
                onChange={(e) =>
                  setImportMode(e.target.value as "append" | "replace")
                }
                className="ui-select"
              >
                <option value="append">追加到当前源末尾（append）</option>
                <option value="replace">替换当前源全部节点（replace）</option>
              </select>
            </div>
          </div>

          {importMode === "replace" && (
            <div role="alert" className="ui-alert-warn text-xs">
              替换模式仅清空并替换当前录播源（{activeSource.bvid}
              ）下的时间轴，不会影响本场其他录播源。
            </div>
          )}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="imp-raw-text" className="ui-label mb-0">
                粘贴课代表时间轴文本（支持 MM:SS、HH:MM:SS、区间与 [P2] 分 P 切换）
              </label>
              <button
                type="button"
                onClick={() => setRawText(SAMPLE_TIMELINE)}
                className="text-xs text-accent hover:underline cursor-pointer"
              >
                填入示例文本
              </button>
            </div>
            <textarea
              id="imp-raw-text"
              rows={7}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder={"[P1]\n00:00 开场打招呼\n00:14:20 杂谈分享..."}
              className="ui-textarea font-mono text-xs"
            />
          </div>

          {/* 解析预览与告警 */}
          {rawText.trim() && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="ui-badge ui-badge-ok font-mono">
                  已解析 {activePreview.segments.length} 条
                </span>
                {activePreview.warnings.length > 0 && (
                  <span className="ui-badge ui-badge-warn font-mono">
                    {activePreview.warnings.length} 行告警
                  </span>
                )}
                {serverPreview && (
                  <span className="ui-badge ui-badge-accent">
                    已通过服务端校验
                  </span>
                )}
              </div>

              {activePreview.warnings.length > 0 && (
                <div className="ui-alert-warn text-xs space-y-1 max-h-32 overflow-y-auto">
                  {activePreview.warnings.map((w, idx) => (
                    <p key={idx} className="font-mono">
                      第 {w.line} 行：{w.reason} — {w.raw}
                    </p>
                  ))}
                </div>
              )}

              {activePreview.segments.length > 0 && (
                <div className="ui-table-wrap max-h-60 overflow-y-auto">
                  <table className="ui-table">
                    <thead>
                      <tr>
                        <th>分 P</th>
                        <th>时间</th>
                        <th>段落分类</th>
                        <th>标题</th>
                      </tr>
                    </thead>
                    <tbody>
                      {activePreview.segments.map((seg, idx) => (
                        <tr key={`${seg.pageNum}-${seg.startSec}-${idx}`}>
                          <td className="font-mono">P{seg.pageNum}</td>
                          <td>
                            <span className="ui-timestamp">
                              {formatSeconds(seg.startSec)}
                              {seg.endSec !== null
                                ? `–${formatSeconds(seg.endSec)}`
                                : ""}
                            </span>
                          </td>
                          <td>
                            {seg.segmentType ? (
                              <span className="ui-badge ui-badge-accent">
                                {getSegmentTypeLabel(seg.segmentType)}
                              </span>
                            ) : (
                              <span className="text-xs text-ink-muted">—</span>
                            )}
                          </td>
                          <td className="font-medium text-ink">{seg.title}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </AdminModal>
    </div>
  );
}
