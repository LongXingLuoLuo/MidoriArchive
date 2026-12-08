import { useEffect, useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import {
  patchTrackerAlertChannel,
  saveTrackerAlertChannel,
  type TrackerAlertCategory,
  type TrackerAlertChannelDto,
  type TrackerAlertChannelType,
} from "@/web/api/admin";
import {
  Button,
  Checkbox,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  toast,
} from "@/web/components/ui";
import { extractErrorMessage } from "@/web/pages/admin/adminUtils";

interface Props {
  open: boolean;
  editing: TrackerAlertChannelDto | null;
  onOpenChange: (open: boolean) => void;
  onSaved: (channel: TrackerAlertChannelDto) => void;
}

const ALL_CATEGORIES: Array<{ value: TrackerAlertCategory; label: string }> = [
  { value: "cookie_expired", label: "Cookie 过期" },
  { value: "risk_control", label: "B 站风控熔断" },
];

export function TrackerAlertChannelDialog({ open, editing, onOpenChange, onSaved }: Props) {
  const isEdit = Boolean(editing);
  const [id, setId] = useState("");
  const [name, setName] = useState("");
  const [type, setType] = useState<TrackerAlertChannelType>("onebot");
  const [enabled, setEnabled] = useState(true);
  const [categories, setCategories] = useState<TrackerAlertCategory[]>(["cookie_expired", "risk_control"]);

  // OneBot fields
  const [onebotApiUrl, setOnebotApiUrl] = useState("");
  const [onebotAccessToken, setOnebotAccessToken] = useState("");
  const [onebotTargetType, setOnebotTargetType] = useState<"group" | "private">("group");
  const [onebotTargetId, setOnebotTargetId] = useState("");

  // SMTP fields
  const [smtpHost, setSmtpHost] = useState("");
  const [smtpPort, setSmtpPort] = useState("465");
  const [smtpSecure, setSmtpSecure] = useState(true);
  const [smtpUser, setSmtpUser] = useState("");
  const [smtpPass, setSmtpPass] = useState("");
  const [smtpFrom, setSmtpFrom] = useState("");
  const [smtpTo, setSmtpTo] = useState("");

  // Webhook fields
  const [webhookUrl, setWebhookUrl] = useState("");
  const [webhookAuthToken, setWebhookAuthToken] = useState("");
  const [webhookFormat, setWebhookFormat] = useState<"generic" | "feishu" | "wecom" | "dingtalk">("generic");

  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setFormError(null);
    if (editing) {
      setId(editing.id);
      setName(editing.name);
      setType(editing.type);
      setEnabled(editing.enabled);
      setCategories(editing.categories.length ? editing.categories : ["cookie_expired", "risk_control"]);
      const cfg = editing.config ?? {};
      setOnebotApiUrl(typeof cfg.apiUrl === "string" ? cfg.apiUrl : "");
      setOnebotAccessToken("");
      setOnebotTargetType(cfg.targetType === "private" ? "private" : "group");
      setOnebotTargetId(cfg.targetId !== undefined ? String(cfg.targetId) : "");

      setSmtpHost(typeof cfg.host === "string" ? cfg.host : "");
      setSmtpPort(typeof cfg.port === "number" ? String(cfg.port) : "465");
      setSmtpSecure(cfg.secure !== false);
      setSmtpUser(typeof cfg.user === "string" ? cfg.user : "");
      setSmtpPass("");
      setSmtpFrom(typeof cfg.from === "string" ? cfg.from : "");
      setSmtpTo(typeof cfg.to === "string" ? cfg.to : "");

      setWebhookUrl(typeof cfg.url === "string" ? cfg.url : "");
      setWebhookAuthToken("");
      const fmt = cfg.format;
      setWebhookFormat(fmt === "feishu" || fmt === "wecom" || fmt === "dingtalk" ? fmt : "generic");
    } else {
      setId("");
      setName("");
      setType("onebot");
      setEnabled(true);
      setCategories(["cookie_expired", "risk_control"]);
      setOnebotApiUrl("");
      setOnebotAccessToken("");
      setOnebotTargetType("group");
      setOnebotTargetId("");
      setSmtpHost("");
      setSmtpPort("465");
      setSmtpSecure(true);
      setSmtpUser("");
      setSmtpPass("");
      setSmtpFrom("");
      setSmtpTo("");
      setWebhookUrl("");
      setWebhookAuthToken("");
      setWebhookFormat("generic");
    }
  }, [open, editing]);

  const toggleCategory = (cat: TrackerAlertCategory) => {
    setCategories((prev) =>
      prev.includes(cat) ? prev.filter((item) => item !== cat) : [...prev, cat],
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!name.trim()) {
      setFormError("请填写渠道名称");
      return;
    }
    if (!categories.length) {
      setFormError("请至少勾选一种告警类别");
      return;
    }

    let config: Record<string, unknown>;
    if (type === "onebot") {
      if (!onebotApiUrl.trim() || !onebotTargetId.trim()) {
        setFormError("请填写 OneBot API 地址和目标 QQ 号/群号");
        return;
      }
      config = {
        apiUrl: onebotApiUrl.trim(),
        targetType: onebotTargetType,
        targetId: onebotTargetId.trim(),
        ...(onebotAccessToken.trim() ? { accessToken: onebotAccessToken.trim() } : {}),
      };
    } else if (type === "smtp") {
      const portNum = Number(smtpPort);
      if (!smtpHost.trim() || !smtpUser.trim() || !Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
        setFormError("请填写有效的 SMTP 服务器、端口与用户名");
        return;
      }
      if (!isEdit && !smtpPass.trim()) {
        setFormError("新增 SMTP 渠道时必须填写密码/授权码");
        return;
      }
      config = {
        host: smtpHost.trim(),
        port: portNum,
        secure: smtpSecure,
        user: smtpUser.trim(),
        ...(smtpPass.trim() ? { pass: smtpPass.trim() } : {}),
        ...(smtpFrom.trim() ? { from: smtpFrom.trim() } : {}),
        ...(smtpTo.trim() ? { to: smtpTo.trim() } : {}),
      };
    } else {
      if (!webhookUrl.trim()) {
        setFormError("请填写 Webhook URL");
        return;
      }
      config = {
        url: webhookUrl.trim(),
        format: webhookFormat,
        ...(webhookAuthToken.trim() ? { authToken: webhookAuthToken.trim() } : {}),
      };
    }

    setSaving(true);
    try {
      const res = isEdit && editing
        ? await patchTrackerAlertChannel(editing.id, {
            name: name.trim(),
            enabled,
            categories,
            config,
          })
        : await saveTrackerAlertChannel({
            ...(id.trim() ? { id: id.trim() } : {}),
            name: name.trim(),
            type,
            enabled,
            categories,
            config,
          });
      toast.success(isEdit ? "报警渠道已更新" : "报警渠道已添加");
      onSaved(res.item);
      onOpenChange(false);
    } catch (err) {
      setFormError(extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!saving) onOpenChange(next); }}>
      <DialogContent size="default">
        <DialogHeader>
          <DialogTitle>{isEdit ? "编辑远程报警渠道" : "新增远程报警渠道"}</DialogTitle>
          <DialogDescription>
            配置国内节点触发 B 站 Cookie 过期或风控熔断时的通知渠道，保存后立即热生效。
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(e) => void handleSubmit(e)}>
          <DialogBody className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="alert-name" className="text-xs font-medium text-ink">
                  渠道名称
                </label>
                <Input
                  id="alert-name"
                  value={name}
                  placeholder="例如：NapCat 运维群"
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-ink">渠道类型</label>
                <Select
                  value={type}
                  disabled={isEdit}
                  onValueChange={(val) => setType(val as TrackerAlertChannelType)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="onebot">OneBot / NapCat</SelectItem>
                    <SelectItem value="smtp">SMTP 邮件</SelectItem>
                    <SelectItem value="webhook">Webhook（飞书 / 企微 / 钉钉 / 通用）</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {!isEdit && (
              <div className="space-y-1.5">
                <label htmlFor="alert-id" className="text-xs font-medium text-ink">
                  自定义渠道 ID（可选）
                </label>
                <Input
                  id="alert-id"
                  value={id}
                  placeholder="留空自动生成 UUID，例如 napcat-ops-group"
                  spellCheck={false}
                  onChange={(e) => setId(e.target.value)}
                />
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
              <div className="flex flex-wrap items-center gap-4">
                {ALL_CATEGORIES.map((cat) => (
                  <label key={cat.value} className="flex items-center gap-2 text-xs text-ink">
                    <Checkbox
                      checked={categories.includes(cat.value)}
                      onCheckedChange={() => toggleCategory(cat.value)}
                    />
                    {cat.label}
                  </label>
                ))}
              </div>
              <label className="flex items-center gap-2 text-xs text-ink">
                <Switch checked={enabled} onCheckedChange={setEnabled} />
                启用渠道
              </label>
            </div>

            <div className="space-y-3 border-t border-line pt-3">
              {type === "onebot" && (
                <>
                  <div className="space-y-1.5">
                    <label htmlFor="ob-url" className="text-xs font-medium text-ink">
                      OneBot HTTP API 地址
                    </label>
                    <Input
                      id="ob-url"
                      value={onebotApiUrl}
                      placeholder="http://127.0.0.1:3000"
                      spellCheck={false}
                      onChange={(e) => setOnebotApiUrl(e.target.value)}
                    />
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-ink">发送目标类型</label>
                      <Select
                        value={onebotTargetType}
                        onValueChange={(val) => setOnebotTargetType(val as "group" | "private")}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="group">QQ 群聊（group）</SelectItem>
                          <SelectItem value="private">QQ 私聊（private）</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <label htmlFor="ob-target" className="text-xs font-medium text-ink">
                        {onebotTargetType === "group" ? "目标群号" : "目标 QQ 号"}
                      </label>
                      <Input
                        id="ob-target"
                        value={onebotTargetId}
                        inputMode="numeric"
                        placeholder="纯数字 ID"
                        spellCheck={false}
                        onChange={(e) => setOnebotTargetId(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="ob-token" className="text-xs font-medium text-ink">
                      Access Token（可选）
                    </label>
                    <Input
                      id="ob-token"
                      type="password"
                      value={onebotAccessToken}
                      placeholder={isEdit ? "留空则保留原 Token" : "如 NapCat 配置了 HTTP Token 则填写"}
                      autoComplete="new-password"
                      onChange={(e) => setOnebotAccessToken(e.target.value)}
                    />
                  </div>
                </>
              )}

              {type === "smtp" && (
                <>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="space-y-1.5 sm:col-span-2">
                      <label htmlFor="smtp-host" className="text-xs font-medium text-ink">SMTP 主机</label>
                      <Input
                        id="smtp-host"
                        value={smtpHost}
                        placeholder="smtp.qq.com"
                        spellCheck={false}
                        onChange={(e) => setSmtpHost(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label htmlFor="smtp-port" className="text-xs font-medium text-ink">端口</label>
                      <Input
                        id="smtp-port"
                        value={smtpPort}
                        inputMode="numeric"
                        onChange={(e) => setSmtpPort(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label htmlFor="smtp-user" className="text-xs font-medium text-ink">登录账号</label>
                      <Input
                        id="smtp-user"
                        value={smtpUser}
                        spellCheck={false}
                        onChange={(e) => setSmtpUser(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label htmlFor="smtp-pass" className="text-xs font-medium text-ink">密码 / 授权码</label>
                      <Input
                        id="smtp-pass"
                        type="password"
                        value={smtpPass}
                        placeholder={isEdit ? "留空则保留原密码" : "必填"}
                        autoComplete="new-password"
                        onChange={(e) => setSmtpPass(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label htmlFor="smtp-from" className="text-xs font-medium text-ink">发件人（可选）</label>
                      <Input id="smtp-from" value={smtpFrom} spellCheck={false} onChange={(e) => setSmtpFrom(e.target.value)} />
                    </div>
                    <div className="space-y-1.5">
                      <label htmlFor="smtp-to" className="text-xs font-medium text-ink">收件人（可选，逗号分隔）</label>
                      <Input id="smtp-to" value={smtpTo} spellCheck={false} onChange={(e) => setSmtpTo(e.target.value)} />
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-xs text-ink">
                    <Switch checked={smtpSecure} onCheckedChange={setSmtpSecure} />
                    启用 SSL/TLS（465 端口通常开启）
                  </label>
                </>
              )}

              {type === "webhook" && (
                <>
                  <div className="space-y-1.5">
                    <label htmlFor="wh-url" className="text-xs font-medium text-ink">Webhook URL</label>
                    <Input
                      id="wh-url"
                      value={webhookUrl}
                      placeholder="https://open.feishu.cn/open-apis/bot/v2/hook/..."
                      spellCheck={false}
                      onChange={(e) => setWebhookUrl(e.target.value)}
                    />
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-ink">消息格式</label>
                      <Select
                        value={webhookFormat}
                        onValueChange={(val) => setWebhookFormat(val as typeof webhookFormat)}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="generic">Generic JSON</SelectItem>
                          <SelectItem value="feishu">飞书机器人</SelectItem>
                          <SelectItem value="wecom">企业微信机器人</SelectItem>
                          <SelectItem value="dingtalk">钉钉机器人</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <label htmlFor="wh-token" className="text-xs font-medium text-ink">Bearer Token（可选）</label>
                      <Input
                        id="wh-token"
                        type="password"
                        value={webhookAuthToken}
                        placeholder={isEdit ? "留空则保留原 Token" : "可选"}
                        autoComplete="new-password"
                        onChange={(e) => setWebhookAuthToken(e.target.value)}
                      />
                    </div>
                  </div>
                </>
              )}
            </div>

            {formError && (
              <p role="alert" className="text-xs text-status-danger">
                {formError}
              </p>
            )}
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={saving} onClick={() => onOpenChange(false)}>
              取消
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="animate-spin" aria-hidden="true" />}
              {isEdit ? "保存修改" : "添加渠道"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
