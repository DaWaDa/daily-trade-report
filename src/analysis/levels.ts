import { findSwings } from './technicalAnalysis';
import { Candle, IntradayBar, KeyLevel } from '../types/trading';
import { isNyseTradingDay, sessionDateEt } from '../utils/dates';

export interface NamedPrice {
  price: number;
  label: string;
}

const HALF_DOLLAR_CENTS = 50;

export function roundToHalfDollar(price: number): number {
  const cents = Math.round(price * 100);
  return (Math.round(cents / HALF_DOLLAR_CENTS) * HALF_DOLLAR_CENTS) / 100;
}

export function formatLevelPrice(price: number): string {
  return roundToHalfDollar(price).toFixed(2);
}

interface TouchBucket {
  price: number;
  touches: number;
  lastDate: string;
  labels: string[];
}

function centsKey(price: number): number {
  return Math.round(roundToHalfDollar(price) * 100);
}

/**
 * Drop a wick only when it is a bad print: more than 2% of price beyond the
 * candle body and more than four times that body. Normal SPY wicks stay put.
 */
export function sanitizeBars<T extends { open: number; high: number; low: number; close: number; volume?: number }>(
  bars: T[]
): T[] {
  if (bars.length === 0) return [];
  const usable = bars.filter(
    (bar) => !((bar.volume ?? 1) === 0 && bar.high - bar.low > Math.abs(bar.close) * 0.02)
  );
  return usable.map((bar) => {
    const bodyHigh = Math.max(bar.open, bar.close);
    const bodyLow = Math.min(bar.open, bar.close);
    const body = Math.max(bar.close * 0.0005, bodyHigh - bodyLow);
    const outlier = bar.close * 0.02;
    let high = bar.high;
    let low = bar.low;
    if (high - bodyHigh > outlier && high - bodyHigh > body * 4) high = bodyHigh;
    if (bodyLow - low > outlier && bodyLow - low > body * 4) low = bodyLow;
    if (high === bar.high && low === bar.low) return bar;
    return { ...bar, high: Number(high.toFixed(2)), low: Number(low.toFixed(2)) };
  });
}

function lastTradingSessions(bars: IntradayBar[], sessions: number): IntradayBar[] {
  const dates: string[] = [];
  for (const bar of bars) {
    const date = bar.date || sessionDateEt(bar.time);
    if (!isNyseTradingDay(date)) continue;
    if (dates[dates.length - 1] !== date) dates.push(date);
  }
  const keep = new Set(dates.slice(-sessions));
  return bars.filter((bar) => keep.has(bar.date || sessionDateEt(bar.time)));
}

function asCandles(bars: IntradayBar[]): Candle[] {
  return bars.map((bar) => ({
    date: new Date(bar.time).toISOString(),
    open: bar.open,
    high: bar.high,
    low: bar.low,
    close: bar.close,
    volume: bar.volume,
  }));
}

function bucketFor(map: Map<number, TouchBucket>, price: number, date: string): TouchBucket {
  const rounded = roundToHalfDollar(price);
  const key = centsKey(rounded);
  const existing = map.get(key);
  if (existing) return existing;
  const created: TouchBucket = { price: rounded, touches: 0, lastDate: date, labels: [] };
  map.set(key, created);
  return created;
}

function takeSide(
  buckets: Map<number, TouchBucket>,
  candidates: TouchBucket[],
  lastPrice: number,
  direction: 'above' | 'below'
): TouchBucket[] {
  const onSide = candidates.filter((level) =>
    direction === 'above' ? level.price > lastPrice : level.price < lastPrice
  );
  const byDistance = (a: TouchBucket, b: TouchBucket) =>
    Math.abs(a.price - lastPrice) - Math.abs(b.price - lastPrice) || b.touches - a.touches;
  const references = onSide.filter((level) => level.labels.length > 0).sort(byDistance);
  const hourly = onSide.filter((level) => level.labels.length === 0).sort(byDistance);

  const picked: TouchBucket[] = [];
  const used = new Set<number>();
  const add = (level: TouchBucket) => {
    if (picked.length >= 4) return;
    const key = centsKey(level.price);
    if (used.has(key)) return;
    const above = level.price > lastPrice;
    const below = level.price < lastPrice;
    if (direction === 'above' && !above) return;
    if (direction === 'below' && !below) return;
    used.add(key);
    picked.push(level);
  };

  for (const level of references) add(level);
  for (const level of hourly) add(level);

  let price = roundToHalfDollar(lastPrice);
  const step = direction === 'above' ? 0.5 : -0.5;
  if (direction === 'above' && price <= lastPrice) price += 0.5;
  if (direction === 'below' && price >= lastPrice) price -= 0.5;
  for (let guard = 0; picked.length < 4 && guard < 80; guard += 1) {
    const existing = buckets.get(centsKey(price));
    add(existing ?? { price, touches: 0, lastDate: '', labels: [] });
    price = roundToHalfDollar(price + step);
  }

  return picked;
}

function toKeyLevel(level: TouchBucket, lastPrice: number, index: number): KeyLevel {
  const label = level.labels.length > 0 ? level.labels.join('/') : undefined;
  return {
    id: `lvl-${level.price.toFixed(2)}-${label ?? index}`,
    price: level.price,
    type: level.price <= lastPrice ? 'support' : 'resistance',
    touches: level.touches,
    strength: Math.min(100, 30 + level.touches * 8 + (label ? 12 : 0)),
    lastTouchedDate: level.lastDate,
    label,
  };
}

/**
 * Eight chart levels: four above and four below `lastPrice`.
 *
 * Hourly swing wicks over the last ~10 sessions are rounded to the nearest
 * half dollar and ranked by how often a wick lands on that price. Premarket
 * high/low and the prior day high/low/close are kept on their side of price,
 * then the remaining slots are the nearest hourly levels.
 */
export function buildChartLevels(input: {
  hourly: IntradayBar[];
  lastPrice: number;
  references: NamedPrice[];
  sessions?: number;
}): KeyLevel[] {
  const ordered = [...input.hourly].sort((a, b) => a.time - b.time);
  const window = sanitizeBars(lastTradingSessions(ordered, input.sessions ?? 10));
  const swings = findSwings(asCandles(window), 2);
  const buckets = new Map<number, TouchBucket>();

  for (const swing of swings) {
    const source = window[swing.index];
    const date = source?.date || sessionDateEt(source?.time ?? 0);
    bucketFor(buckets, swing.price, date);
  }

  for (const bar of window) {
    const date = bar.date || sessionDateEt(bar.time);
    for (const wick of [bar.high, bar.low]) {
      const bucket = buckets.get(centsKey(wick));
      if (!bucket) continue;
      bucket.touches += 1;
      if (date > bucket.lastDate) bucket.lastDate = date;
    }
  }

  for (const reference of input.references) {
    if (!Number.isFinite(reference.price)) continue;
    const date = window[window.length - 1]?.date ?? '';
    const bucket = bucketFor(buckets, reference.price, date);
    if (!bucket.labels.includes(reference.label)) bucket.labels.push(reference.label);
    if (bucket.touches < 2) bucket.touches = 2;
  }

  const candidates = Array.from(buckets.values()).filter(
    (level) => level.labels.length > 0 || level.touches >= 2
  );
  const above = takeSide(buckets, candidates, input.lastPrice, 'above');
  const below = takeSide(buckets, candidates, input.lastPrice, 'below');
  return [...above, ...below]
    .map((level, index) => toKeyLevel(level, input.lastPrice, index))
    .sort((a, b) => b.price - a.price);
}

export function countDirectionalLevels(levels: KeyLevel[], lastPrice: number): { above: number; below: number } {
  return {
    above: levels.filter((level) => level.price > lastPrice).length,
    below: levels.filter((level) => level.price < lastPrice).length,
  };
}
