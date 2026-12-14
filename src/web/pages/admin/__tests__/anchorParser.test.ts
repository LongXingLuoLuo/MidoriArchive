import { describe, expect, it } from "bun:test";
import {
  formatAnchorInputValue,
  formatWorkAnchorSummary,
  parseSmartAnchorInput,
} from "@/web/pages/admin/adminUtils";

describe("parseSmartAnchorInput", () => {
  it("空值与零时间返回默认从头播放并保留已有 L1 级别", () => {
    for (const raw of ["", "   ", "0", "00:00", "0:00", "00:00:00", "0s"]) {
      const res = parseSmartAnchorInput(raw);
      expect(res.ok).toBe(true);
      expect(res.anchor).toEqual({ level: 4 });
      expect(res.preview).toBe("默认从头播放");
      expect(res.warning).toBeUndefined();
      expect(res.error).toBeUndefined();
    }

    const preserveL1 = parseSmartAnchorInput("00:00", { existingLevel: 1 });
    expect(preserveL1.ok).toBe(true);
    expect(preserveL1.anchor).toEqual({ level: 1 });
    expect(preserveL1.preview).toBe("默认从头播放");
  });

  it("解析纯时间写法（MM:SS / 中文冒号 / HH:MM:SS / 超60分钟 / 秒数 / hms）", () => {
    expect(parseSmartAnchorInput("14:20")).toEqual({
      ok: true,
      anchor: { level: 3, page: 1, startSec: 860 },
      preview: "将跳至 14:20",
    });

    expect(parseSmartAnchorInput(" 14：20 ")).toEqual({
      ok: true,
      anchor: { level: 3, page: 1, startSec: 860 },
      preview: "将跳至 14:20",
    });

    expect(parseSmartAnchorInput("1:02:30")).toEqual({
      ok: true,
      anchor: { level: 3, page: 1, startSec: 3750 },
      preview: "将跳至 01:02:30",
    });

    expect(parseSmartAnchorInput("65:00")).toEqual({
      ok: true,
      anchor: { level: 3, page: 1, startSec: 3900 },
      preview: "将跳至 01:05:00",
    });

    expect(parseSmartAnchorInput("860")).toEqual({
      ok: true,
      anchor: { level: 3, page: 1, startSec: 860 },
      preview: "将跳至 14:20",
    });

    expect(parseSmartAnchorInput("860s")).toEqual({
      ok: true,
      anchor: { level: 3, page: 1, startSec: 860 },
      preview: "将跳至 14:20",
    });

    expect(parseSmartAnchorInput("1h2m3s")).toEqual({
      ok: true,
      anchor: { level: 3, page: 1, startSec: 3723 },
      preview: "将跳至 01:02:03",
    });

    expect(parseSmartAnchorInput("14m20s")).toEqual({
      ok: true,
      anchor: { level: 3, page: 1, startSec: 860 },
      preview: "将跳至 14:20",
    });

    // 多 P 稿件下省略 P1 时预览仍展示 P1
    expect(parseSmartAnchorInput("14:20", { totalPages: 3 })).toEqual({
      ok: true,
      anchor: { level: 3, page: 1, startSec: 860 },
      preview: "将跳至 P1 · 14:20",
    });
  });

  it("解析带分 P 前缀的写法", () => {
    expect(parseSmartAnchorInput("P2", { totalPages: 3 })).toEqual({
      ok: true,
      anchor: { level: 2, page: 2 },
      preview: "将跳至 P2 开头",
    });

    expect(parseSmartAnchorInput("p2 14:20", { totalPages: 3 })).toEqual({
      ok: true,
      anchor: { level: 3, page: 2, startSec: 860 },
      preview: "将跳至 P2 · 14:20",
    });

    expect(parseSmartAnchorInput("P2 1:02:30", { totalPages: 3 })).toEqual({
      ok: true,
      anchor: { level: 3, page: 2, startSec: 3750 },
      preview: "将跳至 P2 · 01:02:30",
    });

    expect(parseSmartAnchorInput("P2 860s", { totalPages: 3 })).toEqual({
      ok: true,
      anchor: { level: 3, page: 2, startSec: 860 },
      preview: "将跳至 P2 · 14:20",
    });

    expect(parseSmartAnchorInput("P1", { totalPages: 3 })).toEqual({
      ok: true,
      anchor: { level: 4 },
      preview: "默认从头播放",
    });
  });

  it("解析 B 站完整链接与无协议链接（含小数秒与 hash #t）", () => {
    const res1 = parseSmartAnchorInput(
      "https://www.bilibili.com/video/BV1xx411c7mD?p=2&t=860.6",
      { currentBvid: "BV1xx411c7mD", totalPages: 3 },
    );
    expect(res1).toEqual({
      ok: true,
      anchor: { level: 3, page: 2, startSec: 860 },
      preview: "将跳至 P2 · 14:20",
    });

    const res2 = parseSmartAnchorInput(
      "bilibili.com/video/BV1xx411c7mD?p=2&t=120",
      { currentBvid: "bv1xx411c7md", totalPages: 3 },
    );
    expect(res2).toEqual({
      ok: true,
      anchor: { level: 3, page: 2, startSec: 120 },
      preview: "将跳至 P2 · 02:00",
    });

    const resHash = parseSmartAnchorInput(
      "https://www.bilibili.com/video/BV1xx411c7mD/#t=860",
      { currentBvid: "BV1xx411c7mD", totalPages: 1 },
    );
    expect(resHash).toEqual({
      ok: true,
      anchor: { level: 3, page: 1, startSec: 860 },
      preview: "将跳至 14:20",
    });

    const resPageOnly = parseSmartAnchorInput(
      "https://www.bilibili.com/video/BV1xx411c7mD?p=3",
      { currentBvid: "BV1xx411c7mD", totalPages: 3 },
    );
    expect(resPageOnly).toEqual({
      ok: true,
      anchor: { level: 2, page: 3 },
      preview: "将跳至 P3 开头",
    });
  });

  it("BV 号不一致与分 P 越界产生轻量 warning 但不阻断解析", () => {
    const bvMismatch = parseSmartAnchorInput(
      "https://www.bilibili.com/video/BV1yy411c7mE?p=2&t=120",
      { currentBvid: "BV1xx411c7mD", totalPages: 3 },
    );
    expect(bvMismatch.ok).toBe(true);
    expect(bvMismatch.anchor).toEqual({ level: 3, page: 2, startSec: 120 });
    expect(bvMismatch.warning).toBe("链接 BV 与当前录播不一致，请核对");

    const pageOverflow = parseSmartAnchorInput("P5 14:20", { totalPages: 3 });
    expect(pageOverflow.ok).toBe(true);
    expect(pageOverflow.anchor).toEqual({ level: 3, page: 5, startSec: 860 });
    expect(pageOverflow.warning).toBe("该稿件共 3P，请核对分 P");

    const both = parseSmartAnchorInput(
      "bilibili.com/video/BV1yy411c7mE?p=4&t=90",
      { currentBvid: "BV1xx411c7mD", totalPages: 2 },
    );
    expect(both.ok).toBe(true);
    expect(both.warning).toBe(
      "链接 BV 与当前录播不一致，请核对；该稿件共 2P，请核对分 P",
    );
  });

  it("非法输入返回 ok: false 与错误提示", () => {
    for (const bad of [
      "abc",
      "14:60",
      "1:65:00",
      "P0 14:20",
      "P2 xyz",
      "https://www.bilibili.com/video/invalid",
      "https://www.bilibili.com/video/BV1xx411c7mD?p=0",
      "https://www.bilibili.com/video/BV1xx411c7mD?t=abc",
    ]) {
      const res = parseSmartAnchorInput(bad);
      expect(res.ok).toBe(false);
      expect(res.anchor).toBeNull();
      expect(res.error).toBeTruthy();
    }
  });
});

describe("formatAnchorInputValue", () => {
  it("按单 P 与多 P 正确回显初始文本", () => {
    expect(formatAnchorInputValue(null, 1)).toBe("");
    expect(formatAnchorInputValue({ level: 0 }, 3)).toBe("");
    expect(formatAnchorInputValue({ level: 1 }, 1)).toBe("");
    expect(formatAnchorInputValue({ level: 4 }, 3)).toBe("");

    expect(
      formatAnchorInputValue({ level: 3, page: 1, startSec: 860 }, 1),
    ).toBe("14:20");
    expect(
      formatAnchorInputValue({ level: 3, page: 1, startSec: 860 }, 3),
    ).toBe("P1 14:20");
    expect(
      formatAnchorInputValue({ level: 3, page: 2, startSec: 860 }, 3),
    ).toBe("P2 14:20");
    expect(formatAnchorInputValue({ level: 3, page: 2, startSec: 0 }, 3)).toBe(
      "P2",
    );
    expect(formatAnchorInputValue({ level: 2, page: 2 }, 3)).toBe("P2");
    expect(formatAnchorInputValue({ level: 2, page: 1 }, 1)).toBe("");
    expect(formatAnchorInputValue({ level: 2, page: 1 }, 3)).toBe("P1");
  });
});

describe("formatWorkAnchorSummary", () => {
  it("输出不含 L 编号黑话的简洁短语", () => {
    expect(formatWorkAnchorSummary(null)).toBe("从头播放");
    expect(formatWorkAnchorSummary({ level: 4 })).toBe("从头播放");
    expect(formatWorkAnchorSummary({ level: 1 })).toBe("从头播放");
    expect(formatWorkAnchorSummary({ level: 0 })).toBe("不含");
    expect(formatWorkAnchorSummary({ level: 2, page: 2 }, 3)).toBe("P2");
    expect(formatWorkAnchorSummary({ level: 3, page: 1, startSec: 860 }, 1)).toBe(
      "14:20",
    );
    expect(formatWorkAnchorSummary({ level: 3, page: 2, startSec: 860 }, 3)).toBe(
      "P2 14:20",
    );
  });
});
