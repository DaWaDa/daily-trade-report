import { IntradayBar } from '../types/trading';
import { etMinutes, sessionDateEt } from './dates';

export function aggregateIntraday(bars: IntradayBar[], minutes: number): IntradayBar[] {
  if (minutes <= 5) return bars;
  const bucketMs = minutes * 60 * 1000;
  const groups = new Map<number, IntradayBar[]>();
  for (const bar of bars) {
    const bucket = Math.floor(bar.time / bucketMs) * bucketMs;
    const group = groups.get(bucket);
    if (group) group.push(bar);
    else groups.set(bucket, [bar]);
  }

  return Array.from(groups.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([time, group]) => {
      const first = group[0];
      const last = group[group.length - 1];
      return {
        time,
        date: sessionDateEt(time),
        open: first.open,
        high: Math.max(...group.map((bar) => bar.high)),
        low: Math.min(...group.map((bar) => bar.low)),
        close: last.close,
        volume: group.reduce((sum, bar) => sum + bar.volume, 0),
      };
    });
}

export function latestSessionBars(bars: IntradayBar[]): IntradayBar[] {
  if (bars.length === 0) return [];
  const latest = bars[bars.length - 1].date;
  return bars.filter((bar) => bar.date === latest);
}

export function premarketRange(bars: IntradayBar[], sessionDate: string): { high: number; low: number } | null {
  const premarket = bars.filter((bar) => bar.date === sessionDate && isPremarketMinute(bar.time));
  if (premarket.length === 0) return null;
  return {
    high: Math.max(...premarket.map((bar) => bar.high)),
    low: Math.min(...premarket.map((bar) => bar.low)),
  };
}

function isPremarketMinute(ms: number): boolean {
  const minutes = etMinutes(ms);
  return minutes >= 4 * 60 && minutes < 9 * 60 + 30;
}
