import { expect, it } from "bun:test";
import { resolveActionDisplay, resolveAuditTarget } from "../src/web/pages/admin/auditLogDisplay";

it("renders known audit actions in Chinese while retaining unknown action diagnostics", () => {
  for (const action of ["work.batch_create", "auth.bilibili_login", "stream.work_upsert", "stream.work_delete", "video.update", "tracked_up.create", "tracked_up.update", "contributor.create", "contributor.update", "blocklist.sync"]) {
    expect(resolveActionDisplay(action).label).not.toBe(action);
  }
  expect(resolveActionDisplay("work.batch_create").label).toBe("批量创建作品");
  expect(resolveActionDisplay("auth.bilibili_login").label).toBe("扫码登录");
  expect(resolveActionDisplay("future.action").label).toBe("future.action");
});

it("describes unnamed legacy batches without inventing titles", () => {
  expect(resolveAuditTarget({ action: "work.batch_create", targetLabel: null, targetId: null, detailJson: { createdIds: ["a", "b"], existingCount: 1 } }))
    .toBe("共 2 部作品（旧记录未保存作品名称）");
  expect(resolveAuditTarget({ action: "work.batch_create", targetLabel: null, targetId: null, detailJson: null })).toBe("—");
  expect(resolveAuditTarget({ action: "work.create", targetLabel: null, targetId: "id", detailJson: null })).toBe("id");
});
