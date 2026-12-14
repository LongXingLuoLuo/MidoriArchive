/**
 * 静态功能开关。
 *
 * 当前暂时隐藏切片功能（保留数据库 `clips` 表、历史数据与 `blocklist` 联动清理逻辑）。
 * 未来需要重新启用切片功能时，将 `CLIPS_ENABLED` 改为 `true` 即可。
 */
export const CLIPS_ENABLED = false;
