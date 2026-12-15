import type { AdminAuditLogDto, AdminAuditTargetType } from "@/shared/types";
import type { BadgeProps } from "@/web/components/ui/badge";

type BadgeVariant = NonNullable<BadgeProps["variant"]>;

interface ActionMeta {
  action: string;
  label: string;
  targetType: AdminAuditTargetType;
  variant: BadgeVariant;
}

export const KNOWN_ACTIONS: readonly ActionMeta[] = [
  { action: "stream.create", label: "创建场次", targetType: "stream", variant: "success" },
  { action: "stream.import", label: "导入场次", targetType: "stream", variant: "success" },
  { action: "stream.publish", label: "发布场次", targetType: "stream", variant: "success" },
  { action: "stream.archive", label: "归档场次", targetType: "stream", variant: "warn" },
  { action: "stream.update", label: "更新场次", targetType: "stream", variant: "default" },
  { action: "stream.delete", label: "删除场次", targetType: "stream", variant: "destructive" },
  { action: "stream.work_upsert", label: "关联作品", targetType: "stream", variant: "default" },
  { action: "stream.work_delete", label: "移除关联作品", targetType: "stream", variant: "destructive" },
  { action: "work.create", label: "创建作品", targetType: "work", variant: "success" },
  { action: "work.batch_create", label: "批量创建作品", targetType: "work", variant: "success" },
  { action: "work.update", label: "更新作品", targetType: "work", variant: "default" },
  { action: "work.delete", label: "删除作品", targetType: "work", variant: "destructive" },
  { action: "video.upsert", label: "维护录播", targetType: "video", variant: "default" },
  { action: "video.update", label: "更新录播", targetType: "video", variant: "default" },
  { action: "video.delete", label: "删除录播", targetType: "video", variant: "destructive" },
  { action: "clip.create", label: "添加切片", targetType: "clip", variant: "success" },
  { action: "clip.update", label: "更新切片", targetType: "clip", variant: "default" },
  { action: "clip.delete", label: "删除切片", targetType: "clip", variant: "destructive" },
  { action: "tracked_up.upsert", label: "维护跟踪 UP", targetType: "tracked_up", variant: "default" },
  { action: "tracked_up.create", label: "添加跟踪 UP", targetType: "tracked_up", variant: "success" },
  { action: "tracked_up.update", label: "更新跟踪 UP", targetType: "tracked_up", variant: "default" },
  { action: "tracked_up.delete", label: "移除跟踪 UP", targetType: "tracked_up", variant: "destructive" },
  { action: "tracked_up.reorder", label: "调整录播源优先级", targetType: "tracked_up", variant: "default" },
  { action: "contributor.upsert", label: "维护贡献者", targetType: "contributor", variant: "default" },
  { action: "contributor.create", label: "添加贡献者", targetType: "contributor", variant: "success" },
  { action: "contributor.update", label: "更新贡献者", targetType: "contributor", variant: "default" },
  { action: "contributor.delete", label: "移除贡献者", targetType: "contributor", variant: "destructive" },
  { action: "suggestion.approve", label: "采纳反馈", targetType: "suggestion", variant: "success" },
  { action: "suggestion.reject", label: "驳回反馈", targetType: "suggestion", variant: "warn" },
  { action: "suggestion.delete", label: "删除反馈", targetType: "suggestion", variant: "destructive" },
  { action: "blocklist.add", label: "加入黑名单", targetType: "blocklist", variant: "destructive" },
  { action: "blocklist.update", label: "更新黑名单", targetType: "blocklist", variant: "default" },
  { action: "blocklist.sync", label: "同步黑名单", targetType: "blocklist", variant: "default" },
  { action: "blocklist.remove", label: "解除黑名单", targetType: "blocklist", variant: "warn" },
  { action: "admin_user.create", label: "添加协管", targetType: "admin_user", variant: "success" },
  { action: "admin_user.update", label: "更新协管", targetType: "admin_user", variant: "default" },
  { action: "admin_user.delete", label: "移出协管", targetType: "admin_user", variant: "destructive" },
  { action: "admin_user.issue_login_code", label: "签发登录码", targetType: "admin_user", variant: "accent" },
  { action: "admin_user.revoke_login_code", label: "吊销登录码", targetType: "admin_user", variant: "warn" },
  { action: "settings.update", label: "更新设置", targetType: "settings", variant: "default" },
  { action: "settings.reset", label: "重置设置", targetType: "settings", variant: "warn" },
  { action: "tracker.config.update", label: "更新节点凭据", targetType: "settings", variant: "default" },
  { action: "tracker.lives.sync", label: "补拉直播场次", targetType: "settings", variant: "success" },
  { action: "tracker.settings.update", label: "热改节点配置", targetType: "settings", variant: "default" },
  { action: "tracker.settings.reset", label: "重置节点配置", targetType: "settings", variant: "warn" },
  { action: "tracker.alert_channel.save", label: "保存报警渠道", targetType: "settings", variant: "success" },
  { action: "tracker.alert_channel.update", label: "更新报警渠道", targetType: "settings", variant: "default" },
  { action: "tracker.alert_channel.delete", label: "删除报警渠道", targetType: "settings", variant: "destructive" },
  { action: "tracker.alert_channel.test", label: "试发测试告警", targetType: "settings", variant: "accent" },
  { action: "auth.bilibili_login", label: "扫码登录", targetType: "auth", variant: "success" },
  { action: "auth.one_time_login", label: "登录码登录", targetType: "auth", variant: "accent" },
  { action: "auth.emergency_login", label: "应急口令登录", targetType: "auth", variant: "warn" },
];

export const ACTION_META_MAP = new Map<string, ActionMeta>(
  KNOWN_ACTIONS.map((item) => [item.action, item]),
);

export function resolveActionDisplay(action: string): {
  label: string;
  variant: BadgeVariant;
} {
  const known = ACTION_META_MAP.get(action);
  if (known) return { label: known.label, variant: known.variant };
  if (action.includes("delete") || action.includes("remove")) {
    return { label: action, variant: "destructive" };
  }
  if (action.includes("create") || action.includes("publish") || action.includes("login")) {
    return { label: action, variant: "success" };
  }
  if (action.includes("revoke") || action.includes("archive")) {
    return { label: action, variant: "warn" };
  }
  return { label: action, variant: "default" };
}

export function resolveAuditTarget(log: Pick<AdminAuditLogDto, "action" | "targetLabel" | "targetId" | "detailJson">): string {
  const target = log.targetLabel?.trim() || log.targetId?.trim();
  if (target) return target;
  const ids = log.detailJson?.createdIds;
  if (log.action === "work.batch_create" && Array.isArray(ids) && ids.every(id => typeof id === "string")) {
    return `共 ${ids.length} 部作品（旧记录未保存作品名称）`;
  }
  return "—";
}
