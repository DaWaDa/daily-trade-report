/**
 * NYSE session clock for the daily report.
 *
 * The prediction on screen is for a specific NYSE trading day:
 * - On a trading day before 4:30 PM Pacific, that day.
 * - At and after 4:30 PM Pacific, the next day the NYSE is open
 *   (Friday evening skips the weekend, and a Monday holiday).
 * - On weekends and full-day market holidays, the next open session.
 *
 * The published report is generated at 5:30 AM Pacific on trading days and
 * again after the 4:30 PM Pacific close. GitHub cron is UTC and often late,
 * so a delayed run still publishes when the snapshot for that session is
 * missing. Pacific wall time uses America/Los_Angeles, which follows the
 * PST/PDT change. Early-close days are still trading days.
 */

export const PACIFIC_ZONE = 'America/Los_Angeles';
export const NEW_YORK_ZONE = 'America/New_York';

/** 4:30 PM Pacific. At this minute the report rolls to the next NYSE session. */
export const ROLLOVER_HOUR = 16;
export const ROLLOVER_MINUTE = 30;

/** 5:30 AM Pacific. GitHub cron can slip, so the slot is 5:25–5:59 AM. */
export const GENERATION_START_MINUTES = 5 * 60 + 25;
export const GENERATION_END_MINUTES = 6 * 60;

const ROLLOVER_MINUTES = ROLLOVER_HOUR * 60 + ROLLOVER_MINUTE;
const ROLLOVER_PUBLISH_END_MINUTES = 18 * 60;

export interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export function isoDate(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function zonedParts(date: Date, timeZone: string): ZonedParts {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const map: Record<string, string> = {};
  for (const part of fmt.formatToParts(date)) {
    if (part.type !== 'literal') map[part.type] = part.value;
  }
  let hour = Number(map.hour);
  if (hour === 24) hour = 0;
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour,
    minute: Number(map.minute),
    second: Number(map.second),
  };
}

export function pacificParts(date: Date): ZonedParts {
  return zonedParts(date, PACIFIC_ZONE);
}

export function pacificDateIso(date: Date): string {
  const parts = pacificParts(date);
  return isoDate(parts.year, parts.month, parts.day);
}

export function addDays(iso: string, days: number): string {
  const [year, month, day] = iso.split('-').map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + days));
  return isoDate(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate());
}

function weekdayIndex(iso: string): number {
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

function observeFixedHoliday(year: number, month: number, day: number): string {
  const date = new Date(Date.UTC(year, month - 1, day));
  const dow = date.getUTCDay();
  if (dow === 6) date.setUTCDate(date.getUTCDate() - 1);
  else if (dow === 0) date.setUTCDate(date.getUTCDate() + 1);
  return isoDate(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

function nthWeekdayOfMonth(year: number, month: number, weekday: number, n: number): string {
  const firstDow = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const delta = (weekday - firstDow + 7) % 7;
  const day = 1 + delta + (n - 1) * 7;
  return isoDate(year, month, day);
}

function lastWeekdayOfMonth(year: number, month: number, weekday: number): string {
  const last = new Date(Date.UTC(year, month, 0));
  const delta = (last.getUTCDay() - weekday + 7) % 7;
  last.setUTCDate(last.getUTCDate() - delta);
  return isoDate(last.getUTCFullYear(), last.getUTCMonth() + 1, last.getUTCDate());
}

/** Easter Sunday, Anonymous Gregorian algorithm. Month is 1-12. */
export function easterSunday(year: number): { month: number; day: number } {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return { month, day };
}

function goodFriday(year: number): string {
  const easter = easterSunday(year);
  return addDays(isoDate(year, easter.month, easter.day), -2);
}

const holidayCache = new Map<number, Set<string>>();

/** Full-day NYSE closures for a calendar year, including weekend observances. */
export function nyseHolidays(year: number): Set<string> {
  const cached = holidayCache.get(year);
  if (cached) return cached;

  const holidays = new Set<string>();
  const add = (iso: string) => {
    if (iso.startsWith(String(year))) holidays.add(iso);
  };

  add(observeFixedHoliday(year, 1, 1));
  add(observeFixedHoliday(year, 6, 19));
  add(observeFixedHoliday(year, 7, 4));
  add(observeFixedHoliday(year, 12, 25));
  add(nthWeekdayOfMonth(year, 1, 1, 3));
  add(nthWeekdayOfMonth(year, 2, 1, 3));
  add(goodFriday(year));
  add(lastWeekdayOfMonth(year, 5, 1));
  add(nthWeekdayOfMonth(year, 9, 1, 1));
  add(nthWeekdayOfMonth(year, 11, 4, 4));
  // New Year's Day observed on Friday when January 1 of the next year is Saturday.
  add(observeFixedHoliday(year + 1, 1, 1));

  holidayCache.set(year, holidays);
  return holidays;
}

export function isNyseTradingDay(iso: string): boolean {
  const dow = weekdayIndex(iso);
  if (dow === 0 || dow === 6) return false;
  const year = Number(iso.slice(0, 4));
  return !nyseHolidays(year).has(iso);
}

export function nextTradingDay(isoDate: string): string {
  let cursor = addDays(isoDate, 1);
  for (let i = 0; i < 14 && !isNyseTradingDay(cursor); i += 1) {
    cursor = addDays(cursor, 1);
  }
  return cursor;
}

export function previousTradingDay(isoDate: string): string {
  let cursor = addDays(isoDate, -1);
  for (let i = 0; i < 14 && !isNyseTradingDay(cursor); i += 1) {
    cursor = addDays(cursor, -1);
  }
  return cursor;
}

/**
 * Trading day the report should show at `now`.
 * Before 4:30 PM Pacific on an NYSE session, that session.
 * Otherwise the next NYSE open.
 */
export function predictionSessionDate(now: Date): string {
  const parts = pacificParts(now);
  const today = isoDate(parts.year, parts.month, parts.day);
  const minutes = parts.hour * 60 + parts.minute;
  if (isNyseTradingDay(today) && minutes < ROLLOVER_MINUTES) return today;
  return nextTradingDay(today);
}

/** True during the 5:25–5:59 AM Pacific generation slot on an NYSE session. */
export function isReportGenerationTime(now: Date): boolean {
  const parts = pacificParts(now);
  const today = isoDate(parts.year, parts.month, parts.day);
  if (!isNyseTradingDay(today)) return false;
  const minutes = parts.hour * 60 + parts.minute;
  return minutes >= GENERATION_START_MINUTES && minutes < GENERATION_END_MINUTES;
}

/**
 * True from 4:30 PM to 6:00 PM Pacific on an NYSE session.
 * The afternoon cron uses this to publish the upcoming session after the close.
 */
export function isRolloverPublishTime(now: Date): boolean {
  const parts = pacificParts(now);
  const today = isoDate(parts.year, parts.month, parts.day);
  if (!isNyseTradingDay(today)) return false;
  const minutes = parts.hour * 60 + parts.minute;
  return minutes >= ROLLOVER_MINUTES && minutes < ROLLOVER_PUBLISH_END_MINUTES;
}

export function scheduledSlot(
  now: Date,
  existing?: { forecastDate?: string; generatedAt?: string } | null
): 'morning' | 'rollover' | null {
  return publishDecision(now, existing ?? null);
}

/**
 * Publish when the session snapshot is missing, including after a late cron.
 * Before 5:25 AM Pacific, on weekends, and on NYSE holidays, do nothing.
 * A morning snapshot is current once it was generated today at or after 5:25 AM.
 * The after-close snapshot is current once it was generated today at or after 4:30 PM.
 */
export function publishDecision(
  now: Date,
  existing: { forecastDate?: string; generatedAt?: string } | null
): 'morning' | 'rollover' | null {
  const parts = pacificParts(now);
  const today = isoDate(parts.year, parts.month, parts.day);
  if (!isNyseTradingDay(today)) return null;
  const minutes = parts.hour * 60 + parts.minute;
  if (minutes < GENERATION_START_MINUTES) return null;

  const target = predictionSessionDate(now);
  const generatedMinutes = minutesOnPacificDay(existing?.generatedAt, today);
  if (minutes < ROLLOVER_MINUTES) {
    if (
      existing?.forecastDate === target &&
      generatedMinutes !== null &&
      generatedMinutes >= GENERATION_START_MINUTES
    ) {
      return null;
    }
    return 'morning';
  }
  if (
    existing?.forecastDate === target &&
    generatedMinutes !== null &&
    generatedMinutes >= ROLLOVER_MINUTES
  ) {
    return null;
  }
  return 'rollover';
}

function minutesOnPacificDay(iso: string | undefined, today: string): number | null {
  if (!iso) return null;
  const instant = new Date(iso);
  if (Number.isNaN(instant.getTime())) return null;
  const parts = pacificParts(instant);
  if (isoDate(parts.year, parts.month, parts.day) !== today) return null;
  return parts.hour * 60 + parts.minute;
}

export function formatPacificStamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('en-US', {
    timeZone: PACIFIC_ZONE,
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  });
}

export function formatDisplayDate(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function formatEtTime(ms: number): string {
  const parts = zonedParts(new Date(ms), NEW_YORK_ZONE);
  const hour12 = parts.hour % 12 || 12;
  const suffix = parts.hour < 12 ? 'a' : 'p';
  return `${hour12}:${String(parts.minute).padStart(2, '0')}${suffix}`;
}

export function sessionDateEt(ms: number): string {
  const parts = zonedParts(new Date(ms), NEW_YORK_ZONE);
  return isoDate(parts.year, parts.month, parts.day);
}

export function etMinutes(ms: number): number {
  const parts = zonedParts(new Date(ms), NEW_YORK_ZONE);
  return parts.hour * 60 + parts.minute;
}

export function isPremarketEt(ms: number): boolean {
  const minutes = etMinutes(ms);
  return minutes >= 4 * 60 && minutes < 9 * 60 + 30;
}

export function isRegularSessionEt(ms: number): boolean {
  const minutes = etMinutes(ms);
  return minutes >= 9 * 60 + 30 && minutes < 16 * 60;
}

/** Regular-hours close (4:00 PM ET) has passed for this session date. */
export function isRegularSessionClosed(sessionDate: string, now: Date): boolean {
  const today = sessionDateEt(now.getTime());
  if (sessionDate < today) return true;
  if (sessionDate > today) return false;
  return etMinutes(now.getTime()) >= 16 * 60;
}

/**
 * UTC instant whose wall clock in `timeZone` matches the given parts.
 * Used for tests and for building synthetic session bars.
 */
export function instantAtZone(
  timeZone: string,
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number
): Date {
  // Start from a Pacific-standard offset and walk until the zoned clock matches.
  let utc = Date.UTC(year, month - 1, day, hour + 8, minute, 0);
  for (let i = 0; i < 8; i += 1) {
    const got = zonedParts(new Date(utc), timeZone);
    const gotAsUtc = Date.UTC(got.year, got.month - 1, got.day, got.hour, got.minute, 0);
    const want = Date.UTC(year, month - 1, day, hour, minute, 0);
    const diff = want - gotAsUtc;
    if (diff === 0) return new Date(utc);
    utc += diff;
  }
  throw new Error(`Could not resolve ${timeZone} ${year}-${month}-${day} ${hour}:${minute}`);
}

export function instantAtPacific(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number
): Date {
  return instantAtZone(PACIFIC_ZONE, year, month, day, hour, minute);
}
