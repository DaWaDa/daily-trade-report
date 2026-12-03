import { Candle, IntradayBar } from '../types/trading';
import type { MarketBundle } from './marketData';
import { aggregateIntraday } from '../utils/intraday';
import {
  instantAtZone,
  isNyseTradingDay,
  NEW_YORK_ZONE,
  nextTradingDay,
  pacificDateIso,
  previousTradingDay,
  sessionDateEt,
} from '../utils/dates';

function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

export function generateFallbackSpyCandles(tradingDays = 126, end: Date = new Date()): Candle[] {
  const dates: string[] = [];
  let cursor = pacificDateIso(end);
  if (!isNyseTradingDay(cursor)) cursor = previousTradingDay(cursor);
  while (dates.length < tradingDays) {
    dates.push(cursor);
    cursor = previousTradingDay(cursor);
  }
  dates.reverse();

  const candles: Candle[] = [];
  let price = 562;

  for (let i = 0; i < dates.length; i += 1) {
    const wave1 = Math.sin(i * 0.22) * 2.4;
    const wave2 = Math.cos(i * 0.09) * 1.6;
    const noise = ((hashString(dates[i]) % 100) - 50) * 0.035;
    const open = Number(price.toFixed(2));
    const close = Number(Math.max(480, open + wave1 * 0.45 + wave2 * 0.3 + 0.28 + noise).toFixed(2));
    const spread = Math.max(Math.abs(close - open) * 1.35, open * 0.0065);
    const high = Number((Math.max(open, close) + spread * 0.5).toFixed(2));
    const low = Number((Math.min(open, close) - spread * 0.5).toFixed(2));
    candles.push({
      date: dates[i],
      open,
      high,
      low,
      close,
      volume: Math.round(58_000_000 + (hashString(dates[i]) % 32_000_000)),
    });
    price = close;
  }

  return candles;
}

export function generateNextSimulatedCandle(lastCandle: Candle): Candle {
  const date = nextTradingDay(lastCandle.date);
  const seed = hashString(date);
  const drift = ((seed % 100) - 46) / 100;
  const open = Number((lastCandle.close * (1 + drift * 0.004)).toFixed(2));
  const close = Number((open * (1 + drift * 0.018)).toFixed(2));
  const range = Math.max(Math.abs(close - open) * 1.4, lastCandle.close * 0.006);
  return {
    date,
    open,
    close,
    high: Number((Math.max(open, close) + range * 0.45).toFixed(2)),
    low: Number((Math.min(open, close) - range * 0.45).toFixed(2)),
    volume: Math.round(55_000_000 + (seed % 35_000_000)),
  };
}

function lerp(start: number, end: number, t: number): number {
  return start + (end - start) * t;
}

function sessionCurve(t: number, candle: Candle): number {
  if (t < 0.28) return lerp(candle.open, candle.low, t / 0.28);
  if (t < 0.68) return lerp(candle.low, candle.high, (t - 0.28) / 0.4);
  return lerp(candle.high, candle.close, (t - 0.68) / 0.32);
}

/** Builds 5-minute and hourly bars from daily candles so the chart works offline. */
export function synthesizeIntraday(daily: Candle[], days = 12): { hourly: IntradayBar[]; intraday5m: IntradayBar[] } {
  const slice = daily.slice(-days);
  const intraday5m: IntradayBar[] = [];

  for (const candle of slice) {
    const [year, month, day] = candle.date.split('-').map(Number);
    const start = instantAtZone(NEW_YORK_ZONE, year, month, day, 4, 0).getTime();
    const count = 144;
    let previous = candle.open;
    for (let i = 0; i < count; i += 1) {
      const t = i / (count - 1);
      const close = Number(sessionCurve(t, candle).toFixed(2));
      const open = Number(previous.toFixed(2));
      const wobble = ((hashString(`${candle.date}:${i}`) % 7) - 3) * 0.02;
      const high = Number(Math.min(candle.high, Math.max(open, close) + Math.abs(wobble)).toFixed(2));
      const low = Number(Math.max(candle.low, Math.min(open, close) - Math.abs(wobble)).toFixed(2));
      const time = start + i * 5 * 60 * 1000;
      intraday5m.push({
        time,
        date: sessionDateEt(time),
        open,
        high: Math.max(high, open, close),
        low: Math.min(low, open, close),
        close,
        volume: Math.round(candle.volume / count),
      });
      previous = close;
    }
  }

  return { intraday5m, hourly: aggregateIntraday(intraday5m, 60) };
}

export function buildSimulatedBundle(end: Date = new Date()): MarketBundle {
  const daily = generateFallbackSpyCandles(126, end);
  const { hourly, intraday5m } = synthesizeIntraday(daily, 12);
  return { daily, hourly, intraday5m, dataSource: 'simulated' };
}
