import { Candle, IntradayBar } from '../types/trading';
import { etMinutes, isRegularSessionEt } from '../utils/dates';
import { separateLabelYs } from '../utils/chartLayout';

export interface PriceTouch {
  price: number;
  date: string;
  kind: 'high' | 'low';
}

export interface PriceZone {
  low: number;
  high: number;
  anchor: number;
  touches: number;
  since: string;
  highs: number;
  lows: number;
}

export type MapRole = 'resistance' | 'support' | 'open' | 'pivot';

export interface MapLevel {
  id: string;
  price: number;
  role: MapRole;
  name: string;
  detail: string;
  dashed: boolean;
}

const ZONE_GAP = 0.8;
const ZONE_LOOKBACK = 63;

/** Group nearby daily highs and lows. A zone needs at least two touches. */
export function clusterPriceZones(touches: PriceTouch[], gap = ZONE_GAP): PriceZone[] {
  const sorted = touches
    .filter((touch) => Number.isFinite(touch.price) && touch.date)
    .sort((a, b) => a.price - b.price || a.date.localeCompare(b.date));
  const zones: PriceZone[] = [];
  let current: PriceTouch[] = [];

  const flush = () => {
    if (current.length >= 2) zones.push(zoneFrom(current));
    current = [];
  };

  for (const touch of sorted) {
    if (current.length === 0) {
      current = [touch];
      continue;
    }
    const high = Math.max(...current.map((item) => item.price));
    if (touch.price - high <= gap) current.push(touch);
    else {
      flush();
      current = [touch];
    }
  }
  flush();
  return zones.sort((a, b) => b.anchor - a.anchor);
}

/** One-day expected move: prior close × (VIX / 100) / sqrt(252). */
export function vixExpectedMove(priorClose: number, vix: number): { high: number; low: number; move: number } | null {
  if (!(priorClose > 0) || !(vix > 0) || !Number.isFinite(vix)) return null;
  const move = (priorClose * (vix / 100)) / Math.sqrt(252);
  if (!(move > 0)) return null;
  return { move, high: priorClose + move, low: priorClose - move };
}

export function buildLevelsMap(input: {
  daily: Candle[];
  intraday: IntradayBar[];
  /** Forecast session. Premarket on this date is the expected open. */
  sessionDate: string;
  vixClose?: number | null;
}): MapLevel[] {
  const daily = [...input.daily].filter((candle) => Number.isFinite(candle.close)).sort((a, b) => a.date.localeCompare(b.date));
  const completed = daily.filter((candle) => candle.date < input.sessionDate);
  const prior = completed[completed.length - 1];
  if (!prior) return [];

  const recent = completed.slice(-10);
  const tenHigh = Math.max(...recent.map((candle) => candle.high));
  const tenLow = Math.min(...recent.map((candle) => candle.low));
  const history = completed.slice(-ZONE_LOOKBACK);
  const open = expectedOpen(input.intraday, input.sessionDate, prior.date);
  const reference = open?.price ?? prior.close;
  const vwap = sessionVwap(input.intraday, prior.date) ?? (prior.high + prior.low + prior.close) / 3;

  const zones = clusterPriceZones(
    history.flatMap((candle) => [
      { price: candle.high, date: candle.date, kind: 'high' as const },
      { price: candle.low, date: candle.date, kind: 'low' as const },
    ])
  );
  const named = [tenHigh, tenLow, prior.high, prior.low, prior.close, vwap, reference];
  const pickedZones = zones
    .filter((zone) => zone.high - zone.low <= 2.5)
    .filter((zone) => !named.some((price) => zone.high - zone.low < 0.35 && Math.abs(zone.anchor - price) < 0.2))
    .sort((a, b) => Math.abs(a.anchor - reference) - Math.abs(b.anchor - reference) || b.touches - a.touches)
    .slice(0, 4);

  const levels: MapLevel[] = [
    mark('ten-high', tenHigh, reference, '10-day high', 'Top of the 10-session range'),
    mark('ten-low', tenLow, reference, '10-day low', 'Bottom of the 10-session range'),
    mark('prior-high', prior.high, reference, 'Prior-day high', `${prior.date} high`),
    mark('prior-low', prior.low, reference, 'Prior-day low', `${prior.date} low`),
    {
      id: 'pivot',
      price: prior.close,
      role: 'pivot',
      name: 'Prior close / Key pivot',
      detail: 'Gap reference: a fill trades back here',
      dashed: true,
    },
    mark('vwap', vwap, reference, 'Prior-day VWAP', 'Where the average buyer paid yesterday'),
    ...pickedZones.map((zone) => {
      const role = roleFor(zone.anchor, reference);
      const title = role === 'resistance' ? 'Resistance zone' : 'Support zone';
      return {
        id: `zone-${zone.low.toFixed(2)}-${zone.high.toFixed(2)}`,
        price: zone.anchor,
        role,
        name: `${title} ${zone.low.toFixed(2)}–${zone.high.toFixed(2)}`,
        detail: `${zone.touches} daily highs/lows here since ${zone.since.slice(5)}`,
        dashed: false,
      };
    }),
  ];

  if (open) {
    levels.push({
      id: 'expected-open',
      price: open.price,
      role: 'open',
      name: 'Overnight / expected open',
      detail: `SPY pre-market at about ${open.clock}, the price indicated into the open`,
      dashed: false,
    });
  }

  const vixBand = vixExpectedMove(prior.close, input.vixClose ?? Number.NaN);
  if (vixBand) {
    levels.push(
      mark('vix-high', vixBand.high, reference, 'VIX range high', `One-day move implied by VIX ${input.vixClose?.toFixed(2)}`)
    );
    levels.push(
      mark('vix-low', vixBand.low, reference, 'VIX range low', `One-day move implied by VIX ${input.vixClose?.toFixed(2)}`)
    );
  }

  return levels.sort((a, b) => b.price - a.price);
}

export function layoutMapLevels(
  levels: MapLevel[],
  plotHeight: number,
  minGap: number
): Array<MapLevel & { lineY: number; labelY: number }> {
  if (levels.length === 0 || !(plotHeight > 0)) return [];
  const prices = levels.map((level) => level.price);
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  const span = Math.max(0.01, high - low);
  const top = high + span * 0.08;
  const bottom = low - span * 0.08;
  const inner = Math.max(1, plotHeight - 16);
  const lineY = levels.map((level) => 8 + ((top - level.price) / (top - bottom)) * inner);
  const labelY = separateLabelYs(lineY, minGap, 8, plotHeight - 8);
  return levels.map((level, index) => ({ ...level, lineY: lineY[index], labelY: labelY[index] }));
}

function zoneFrom(touches: PriceTouch[]): PriceZone {
  const prices = touches.map((touch) => touch.price);
  const dates = touches.map((touch) => touch.date).sort();
  const latest = [...touches].sort((a, b) => b.date.localeCompare(a.date) || b.price - a.price)[0];
  return {
    low: Math.min(...prices),
    high: Math.max(...prices),
    anchor: latest.price,
    touches: touches.length,
    since: dates[0],
    highs: touches.filter((touch) => touch.kind === 'high').length,
    lows: touches.filter((touch) => touch.kind === 'low').length,
  };
}

function roleFor(price: number, reference: number): 'resistance' | 'support' {
  return price >= reference ? 'resistance' : 'support';
}

function mark(id: string, price: number, reference: number, name: string, detail: string): MapLevel {
  return { id, price, role: roleFor(price, reference), name, detail, dashed: false };
}

function sessionVwap(bars: IntradayBar[], date: string): number | null {
  let traded = 0;
  let volume = 0;
  for (const bar of bars) {
    if (bar.date !== date || !isRegularSessionEt(bar.time) || !(bar.volume > 0)) continue;
    traded += ((bar.high + bar.low + bar.close) / 3) * bar.volume;
    volume += bar.volume;
  }
  return volume > 0 ? traded / volume : null;
}

function expectedOpen(
  bars: IntradayBar[],
  sessionDate: string,
  priorDate: string
): { price: number; clock: string } | null {
  const premarket = bars
    .filter((bar) => bar.date === sessionDate && isPremarket(bar.time))
    .sort((a, b) => a.time - b.time);
  const overnight = premarket.length
    ? premarket
    : bars.filter((bar) => bar.date === priorDate && etMinutes(bar.time) >= 16 * 60).sort((a, b) => a.time - b.time);
  const last = overnight[overnight.length - 1];
  if (!last) return null;
  return { price: last.close, clock: formatClock(last.time) };
}

function isPremarket(ms: number): boolean {
  const minutes = etMinutes(ms);
  return minutes >= 4 * 60 && minutes < 9 * 60 + 30;
}

function formatClock(ms: number): string {
  const minutes = etMinutes(ms);
  const hour24 = Math.floor(minutes / 60);
  const minute = minutes % 60;
  const hour = hour24 % 12 || 12;
  return `${hour}:${String(minute).padStart(2, '0')} ET`;
}
