import { describe, it, expect } from "vitest";
import schedule from "../utils/articleSchedule.js";

const {
  parseScheduledAt,
  resolveCreateSchedule,
  resolveUpdateSchedule,
} = schedule;

// 2026-12-21T02:00:00.000Z = 2026-12-21 10:00:00 (UTC+8)
const NOW = Date.UTC(2026, 11, 20, 2, 0, 0);
const FUTURE_ISO = "2026-12-21T02:00:00.000Z";
const PAST_ISO = "2026-12-19T02:00:00.000Z";

describe("articleSchedule.parseScheduledAt", () => {
  it("未传与空串语义不同", () => {
    expect(parseScheduledAt(undefined)).toEqual({
      provided: false,
      value: null,
    });
    expect(parseScheduledAt(null)).toEqual({ provided: false, value: null });
    expect(parseScheduledAt("")).toEqual({ provided: true, value: null });
    expect(parseScheduledAt("   ")).toEqual({ provided: true, value: null });
  });

  it("带时区的 ISO 按瞬时解析", () => {
    const parsed = parseScheduledAt(FUTURE_ISO);
    expect(parsed.provided).toBe(true);
    expect(parsed.value.toISOString()).toBe("2026-12-21T02:00:00.000Z");

    const offset = parseScheduledAt("2026-12-21T10:00:00+08:00");
    expect(offset.value.toISOString()).toBe("2026-12-21T02:00:00.000Z");
  });

  it("无时区墙钟串按 DB_TIME_ZONE 解释", () => {
    const parsed = parseScheduledAt("2026-12-21 10:00:00", "+08:00");
    expect(parsed.value.toISOString()).toBe("2026-12-21T02:00:00.000Z");

    const noSeconds = parseScheduledAt("2026-12-21T10:00", "+08:00");
    expect(noSeconds.value.toISOString()).toBe("2026-12-21T02:00:00.000Z");

    const withMs = parseScheduledAt("2026-12-21T10:00:00.000", "+08:00");
    expect(withMs.value.toISOString()).toBe("2026-12-21T02:00:00.000Z");

    const utc = parseScheduledAt("2026-12-21 02:00:00", "Z");
    expect(utc.value.toISOString()).toBe("2026-12-21T02:00:00.000Z");
  });

  it("非法格式返回 invalid", () => {
    for (const raw of [
      "not-a-date",
      "2026-12-21",
      "2026-13-40 10:00:00",
      "2026-12-21 25:00:00",
    ]) {
      expect(parseScheduledAt(raw).invalid, raw).toBe(true);
    }
  });
});

describe("articleSchedule.resolveCreateSchedule", () => {
  it("草稿 / 发布：忽略定时时间并清空为 null", () => {
    expect(resolveCreateSchedule("draft", undefined, NOW)).toEqual({
      scheduledAt: null,
    });
    expect(resolveCreateSchedule("published", FUTURE_ISO, NOW)).toEqual({
      scheduledAt: null,
    });
  });

  it("定时发布：要求非空且晚于当前时间", () => {
    expect(resolveCreateSchedule("scheduled", "", NOW)).toEqual({
      error: "定时发布时间不能为空",
    });
    expect(resolveCreateSchedule("scheduled", undefined, NOW)).toEqual({
      error: "定时发布时间不能为空",
    });
    expect(resolveCreateSchedule("scheduled", PAST_ISO, NOW)).toEqual({
      error: "定时发布时间必须晚于当前时间",
    });
    const ok = resolveCreateSchedule("scheduled", FUTURE_ISO, NOW);
    expect(ok.error).toBeUndefined();
    expect(ok.scheduledAt.toISOString()).toBe("2026-12-21T02:00:00.000Z");
  });

  it("非法格式优先报格式错误", () => {
    expect(resolveCreateSchedule("published", "bad", NOW)).toEqual({
      error: "定时发布时间格式不正确",
    });
  });
});

describe("articleSchedule.resolveUpdateSchedule", () => {
  const scheduledExisting = {
    status: "scheduled",
    scheduledAt: new Date("2026-12-21T02:00:00.000Z"),
  };
  const draftExisting = { status: "draft", scheduledAt: null };

  it("草稿/发布 → 定时：要求提供未来时间", () => {
    expect(
      resolveUpdateSchedule(draftExisting, "scheduled", undefined, NOW),
    ).toEqual({ error: "定时发布时间不能为空" });
    expect(
      resolveUpdateSchedule(draftExisting, "scheduled", FUTURE_ISO, NOW).error,
    ).toBeUndefined();
    expect(
      resolveUpdateSchedule(draftExisting, "scheduled", PAST_ISO, NOW),
    ).toEqual({ error: "定时发布时间必须晚于当前时间" });
  });

  it("定时 → 定时：未传保持原计划，传了就校验并更新", () => {
    expect(
      resolveUpdateSchedule(scheduledExisting, "scheduled", undefined, NOW),
    ).toEqual({ scheduledAt: undefined });
    expect(
      resolveUpdateSchedule(scheduledExisting, undefined, undefined, NOW),
    ).toEqual({ scheduledAt: undefined });
    expect(
      resolveUpdateSchedule(scheduledExisting, "scheduled", "", NOW),
    ).toEqual({ error: "定时发布时间不能为空" });
    const next = "2026-12-22T02:00:00.000Z";
    expect(
      resolveUpdateSchedule(scheduledExisting, "scheduled", next, NOW)
        .scheduledAt.toISOString(),
    ).toBe(next);
  });

  it("定时 → 草稿/发布：清空 scheduledAt", () => {
    expect(
      resolveUpdateSchedule(scheduledExisting, "published", undefined, NOW),
    ).toEqual({ scheduledAt: null });
    expect(
      resolveUpdateSchedule(scheduledExisting, "draft", undefined, NOW),
    ).toEqual({ scheduledAt: null });
    // 不传 status 但仍为定时状态：保持计划
    expect(
      resolveUpdateSchedule(scheduledExisting, undefined, undefined, NOW),
    ).toEqual({ scheduledAt: undefined });
  });

  it("非法格式优先报格式错误", () => {
    expect(
      resolveUpdateSchedule(draftExisting, "draft", "bad", NOW),
    ).toEqual({ error: "定时发布时间格式不正确" });
  });
});
