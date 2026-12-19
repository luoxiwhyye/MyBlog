/**
 * 文章定时发布：入参解析与状态/时间校验（纯函数，可单测）
 *
 * 契约（与 Spring 的 ArticleService 保持一致）：
 *   - 入参 scheduledAt 支持：
 *       1) 带时区的 ISO 8601（如 2026-12-21T01:00:00.000Z / +08:00）—— 按瞬时解析；
 *       2) 无时区的墙钟串（YYYY-MM-DD HH:mm[:ss] 或带 T / 毫秒）—— 按 DB_TIME_ZONE 解释。
 *   - 未传（undefined / null）与传了空串（""）语义不同：
 *       create: 仅 status=scheduled 时要求非空且晚于当前时间；其他状态一律清空为 null。
 *       update: nextStatus=scheduled 且未传 scheduledAt 时沿用已有计划；
 *               传了空串视为「提供但为空」→ 报错；切到非 scheduled 时清空为 null。
 *   - 错误文案两端逐字一致：
 *       "定时发布时间格式不正确" / "定时发布时间不能为空" / "定时发布时间必须晚于当前时间"
 */

const DB_TIME_ZONE = process.env.DB_TIME_ZONE || "+08:00";

const resolveOffsetMinutes = (tz) => {
  const value = String(tz || "").trim();
  if (!value || value.toLowerCase() === "local") {
    return -new Date().getTimezoneOffset();
  }
  if (value === "Z" || value.toUpperCase() === "UTC") return 0;
  const matched = /^([+-])(\d{1,2})(?::?(\d{2}))?$/.exec(value);
  if (!matched) return null;
  return (
    (matched[1] === "-" ? -1 : 1) *
    (Number(matched[2]) + Number(matched[3] || 0) / 60) *
    60
  );
};

const WALL_CLOCK_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d{1,3})?$/;

const parseWallClock = (text, timeZone) => {
  const matched = WALL_CLOCK_PATTERN.exec(text);
  if (!matched) return null;
  const year = Number(matched[1]);
  const month = Number(matched[2]);
  const day = Number(matched[3]);
  const hour = Number(matched[4]);
  const minute = Number(matched[5]);
  const second = Number(matched[6] || 0);
  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  ) {
    return null;
  }

  const value = String(timeZone || "").trim();
  if (!value || value.toLowerCase() === "local") {
    return new Date(year, month - 1, day, hour, minute, second);
  }
  const offsetMinutes = resolveOffsetMinutes(value);
  if (offsetMinutes === null) return null;
  return new Date(
    Date.UTC(year, month - 1, day, hour, minute, second) -
      offsetMinutes * 60000,
  );
};

const parseScheduledAt = (raw, timeZone = DB_TIME_ZONE) => {
  if (raw === undefined || raw === null) {
    return { provided: false, value: null };
  }
  const text = String(raw).trim();
  if (!text) return { provided: true, value: null };

  let date = null;
  if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(text)) {
    date = new Date(text);
  } else {
    date = parseWallClock(text, timeZone);
  }
  if (!date || Number.isNaN(date.getTime())) {
    return { provided: true, invalid: true, value: null };
  }
  return { provided: true, value: date };
};

const resolveCreateSchedule = (
  status,
  rawScheduledAt,
  now = Date.now(),
  timeZone = DB_TIME_ZONE,
) => {
  const parsed = parseScheduledAt(rawScheduledAt, timeZone);
  if (parsed.invalid) return { error: "定时发布时间格式不正确" };

  const nextStatus = status || "draft";
  if (nextStatus === "scheduled") {
    if (!parsed.value) return { error: "定时发布时间不能为空" };
    if (parsed.value.getTime() <= now) {
      return { error: "定时发布时间必须晚于当前时间" };
    }
    return { scheduledAt: parsed.value };
  }
  return { scheduledAt: null };
};

const resolveUpdateSchedule = (
  existing,
  requestedStatus,
  rawScheduledAt,
  now = Date.now(),
  timeZone = DB_TIME_ZONE,
) => {
  const nextStatus =
    requestedStatus !== undefined ? requestedStatus : existing.status;
  const parsed = parseScheduledAt(rawScheduledAt, timeZone);
  if (parsed.invalid) return { error: "定时发布时间格式不正确" };

  if (nextStatus === "scheduled") {
    if (parsed.provided) {
      if (!parsed.value) return { error: "定时发布时间不能为空" };
      if (parsed.value.getTime() <= now) {
        return { error: "定时发布时间必须晚于当前时间" };
      }
      return { scheduledAt: parsed.value };
    }
    if (existing.status !== "scheduled" || !existing.scheduledAt) {
      return { error: "定时发布时间不能为空" };
    }
    // 已是定时状态且未传 scheduledAt：保持原有计划，不更新该列
    return { scheduledAt: undefined };
  }
  return { scheduledAt: null };
};

module.exports = {
  DB_TIME_ZONE,
  parseScheduledAt,
  resolveCreateSchedule,
  resolveUpdateSchedule,
};
