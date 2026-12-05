import type { WorkAnchor, WorkCategory, WorkStatus } from "../../src/shared/types";

export interface UkammnadsLive { liveId: string; startDate: number; stopDate: number; title: string; coverUrl?: string }
export interface MergedLiveSession { id: string; startDate: number; stopDate: number; title: string; lives: UkammnadsLive[] }
export interface OfficialReplayArchive { bvid: string; title: string; pubdate: number; duration: number | string; pic?: string; owner?: { mid: number; name: string } }
export interface UpSpaceArchive { bvid: string; title: string; pic: string; length: string; durationSec: number; created: number; mid: string; author: string }
export type CachedVideoView = (OfficialReplayArchive & { missing?: false; pages?: Array<{ page: number; part: string; duration: number; cid?: number }> }) | { bvid: string; missing: true; code: number; message?: string };
export interface OpusNode { word?: { words?: string }; link?: { show_text?: string; link?: string; content_card?: { card_info?: { content_video?: { play_from_time?: number } } } } }
export interface OpusArticleRaw { title: string; author?: { mid: number; name: string }; opus: { content: { paragraphs: Array<{ para_type: number; format?: { heading_type?: number }; text?: { nodes?: OpusNode[] } }> } } }
export interface BackfillAnomaly { type: string; raw: string; detail?: string; candidates?: string[]; streamId?: string; workKey?: string }
export interface ParsedOpusVideoLink { bvid: string | null; rawBvid?: string; label: string; url: string; anchor: WorkAnchor; dateHint?: string; episodeEnd?: number; progressNote?: string }
export interface ParsedOpusEntry { title: string; aliases: string[]; category: WorkCategory; status: WorkStatus; links: ParsedOpusVideoLink[]; raw: string; anomalies: BackfillAnomaly[] }
export interface BackfillWorkSpec { title: string; aliases: string[]; category: WorkCategory; status: WorkStatus }
export interface BackfillVideoWorkRef { title: string; category: WorkCategory; anchor: WorkAnchor; episodeEnd?: number; progressNote?: string }
export interface BackfillVideoSpec { bvid: string; title: string; partIndex?: number | null; availability?: "broken"; uploaderUid: string | null; uploaderName: string | null; coverUrl: string | null; pages: Array<{ page: number; part: string; duration: number; cid?: number }>; works: BackfillVideoWorkRef[] }
export interface BackfillStreamSpec { id: string; startDate: number; stopDate: number; title: string; quickTags: string[]; videos: BackfillVideoSpec[]; inferredFromReplay?: boolean; filledFromUpSpace?: boolean }
export interface BackfillManifest { works: BackfillWorkSpec[]; streams: BackfillStreamSpec[]; anomalies: BackfillAnomaly[]; trackedUps: Array<{ uid: string; name: string }>; contributors: Array<{ uid: string; name: string }> }
export interface BackfillOverrides { bvids?: Record<string, string>; works?: Record<string, string>; sessions?: Record<string, string> }
