import { buildLevelsMap, vixExpectedMove } from './levelsMap';
import { Candle, DirectionBias, IntradayBar } from '../types/trading';
import { etMinutes, isRegularSessionEt } from '../utils/dates';

export interface ScenarioPath {
  id: 'bull' | 'chop' | 'bear';
  label: string;
  probability: number;
  trigger: string;
  targets: string;
  note: string;
}

export interface ScenarioCard {
  subtitle: string;
  paths: [ScenarioPath, ScenarioPath, ScenarioPath];
}

export interface Count {
  held: number;
  total: number;
}

/** Pacific clock such as "7:00 AM PT" as minutes from midnight. */
export function parsePacificClock(timePt: string): number | null {
  const match = timePt.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (!match) return null;
  let hour = Number(match[1]) % 12;
  if (/pm/i.test(match[3])) hour += 12;
  return hour * 60 + Number(match[2]);
}

export function easternLabelFromPacific(timePt: string): string | null {
  const minutes = parsePacificClock(timePt);
  if (minutes === null) return null;
  const eastern = minutes + 180;
  const hour24 = Math.floor(eastern / 60) % 24;
  const minute = eastern % 60;
  const hour = hour24 % 12 || 12;
  const suffix = hour24 >= 12 ? 'pm' : 'am';
  return `${hour}:${String(minute).padStart(2, '0')} ${suffix}`;
}

export function averageTrueRange(candles: Candle[], period = 14): number | null {
  if (candles.length < period + 1) return null;
  const ranges: number[] = [];
  for (let index = 1; index < candles.length; index += 1) {
    const bar = candles[index];
    const previousClose = candles[index - 1].close;
    ranges.push(Math.max(bar.high - bar.low, Math.abs(bar.high - previousClose), Math.abs(bar.low - previousClose)));
  }
  const window = ranges.slice(-period);
  return window.reduce((sum, value) => sum + value, 0) / window.length;
}

export function scenarioProbabilities(
  direction: DirectionBias,
  confidence: number,
  counts: { bull: number; chop: number; bear: number }
): { bull: number; chop: number; bear: number } {
  const model = modelShares(direction, clamp(confidence, 0, 100));
  const total = counts.bull + counts.chop + counts.bear;
  const blended =
    total >= 20
      ? {
          bull: 0.5 * model.bull + 0.5 * (counts.bull / total) * 100,
          chop: 0.5 * model.chop + 0.5 * (counts.chop / total) * 100,
          bear: 0.5 * model.bear + 0.5 * (counts.bear / total) * 100,
        }
      : model;
  return roundTo100(blended);
}

export function gapBreakStats(candles: Candle[]): {
  downGapHighBreak: Count;
  upGapHighBreak: Count;
  downGapLowBreak: Count;
  upGapLowBreak: Count;
} {
  const stats = {
    downGapHighBreak: { held: 0, total: 0 },
    upGapHighBreak: { held: 0, total: 0 },
    downGapLowBreak: { held: 0, total: 0 },
    upGapLowBreak: { held: 0, total: 0 },
  };
  const ordered = [...candles].sort((a, b) => a.date.localeCompare(b.date));
  for (let index = 1; index < ordered.length; index += 1) {
    const prior = ordered[index - 1];
    const day = ordered[index];
    const gap = day.open - prior.close;
    if (Math.abs(gap) < 0.01) continue;
    const down = gap < 0;
    if (day.high > prior.high) {
      const bucket = down ? stats.downGapHighBreak : stats.upGapHighBreak;
      bucket.total += 1;
      if (day.close > prior.high) bucket.held += 1;
    }
    if (day.low < prior.low) {
      const bucket = down ? stats.downGapLowBreak : stats.upGapLowBreak;
      bucket.total += 1;
      if (day.close < prior.low) bucket.held += 1;
    }
  }
  return stats;
}

/** First break of the 9:30–10:00 range, and whether price closed back inside within 30 minutes. */
export function openingRangeFailures(bars: IntradayBar[]): Count {
  const byDate = new Map<string, IntradayBar[]>();
  for (const bar of bars) {
    if (!isRegularSessionEt(bar.time)) continue;
    const group = byDate.get(bar.date) ?? [];
    group.push(bar);
    byDate.set(bar.date, group);
  }
  const result = { held: 0, total: 0 };
  for (const group of byDate.values()) {
    const ordered = [...group].sort((a, b) => a.time - b.time);
    const opening = ordered.filter((bar) => {
      const minutes = etMinutes(bar.time);
      return minutes >= 9 * 60 + 30 && minutes < 10 * 60;
    });
    if (opening.length < 4) continue;
    const orHigh = Math.max(...opening.map((bar) => bar.high));
    const orLow = Math.min(...opening.map((bar) => bar.low));
    const later = ordered.filter((bar) => etMinutes(bar.time) >= 10 * 60);
    const breakIndex = later.findIndex((bar) => bar.close > orHigh || bar.close < orLow);
    if (breakIndex < 0) continue;
    const follow = later.slice(breakIndex + 1, breakIndex + 7);
    if (follow.length < 6) continue;
    result.total += 1;
    const failed = follow.some((bar) => bar.close <= orHigh && bar.close >= orLow);
    if (failed) result.held += 1;
  }
  return result;
}

export function buildScenarioCard(input: {
  daily: Candle[];
  intraday: IntradayBar[];
  sessionDate: string;
  direction: DirectionBias;
  confidence: number;
  releases?: Array<{ title: string; date: string; timePt: string }>;
  fomcDecisionDates?: string[];
  vixClose?: number | null;
}): ScenarioCard | null {
  const map = buildLevelsMap({
    daily: input.daily,
    intraday: input.intraday,
    sessionDate: input.sessionDate,
    vixClose: input.vixClose,
  });
  const priorHigh = map.find((level) => level.id === 'prior-high');
  const priorLow = map.find((level) => level.id === 'prior-low');
  const vwap = map.find((level) => level.id === 'vwap');
  const expected = map.find((level) => level.id === 'expected-open');
  if (!priorHigh || !priorLow || !vwap) return null;

  const completed = [...input.daily]
    .filter((candle) => candle.date < input.sessionDate)
    .sort((a, b) => a.date.localeCompare(b.date));
  const prior = completed[completed.length - 1];
  if (!prior) return null;
  const atr = averageTrueRange(completed);
  const atrHigh = atr === null ? null : prior.close + atr;
  const atrLow = atr === null ? null : prior.close - atr;
  const vixBand = vixExpectedMove(prior.close, input.vixClose ?? Number.NaN);
  const bullTargets = nextPrices(
    map
      .filter((level) => !level.id.startsWith('vix-') && level.price > priorHigh.price + 0.05)
      .map((level) => level.price),
    atrHigh
  );
  const bearTargets = nextPrices(
    map
      .filter((level) => !level.id.startsWith('vix-') && level.price < priorLow.price - 0.05)
      .map((level) => level.price),
    atrLow,
    'down'
  );

  const outcomes = pathCounts(completed);
  const probabilities = scenarioProbabilities(input.direction, input.confidence, outcomes);
  const gap = expected ? expected.price - prior.close : null;
  const gaps = gapBreakStats(completed);
  const opening = openingRangeFailures(input.intraday);
  const event = sessionEvent(input.sessionDate, input.releases ?? [], input.fomcDecisionDates ?? []);
  const tenAm = (input.releases ?? []).some(
    (release) => release.date === input.sessionDate && easternLabelFromPacific(release.timePt) === '10:00 am'
  );

  const bullNote = [
    gapNote(gap, gaps.downGapHighBreak, gaps.upGapHighBreak, 'high'),
    rangeNote(bullTargets[bullTargets.length - 1], atrHigh, vixBand?.high ?? null, 'high'),
  ]
    .filter(Boolean)
    .join(' ');
  const bearNote = [
    gapNote(gap, gaps.downGapLowBreak, gaps.upGapLowBreak, 'low'),
    rangeNote(bearTargets[bearTargets.length - 1], atrLow, vixBand?.low ?? null, 'low'),
  ]
    .filter(Boolean)
    .join(' ');
  const chopParts = [
    opening.total >= 3
      ? `Opening-range breaks failed within 30 minutes ${formatCount(opening)}.`
      : '',
    event?.kind === 'fomc' ? `A Fed decision is scheduled at ${event.label} ET.` : '',
  ].filter(Boolean);

  return {
    subtitle: subtitle(tenAm),
    paths: [
      {
        id: 'bull',
        label: 'Bull',
        probability: probabilities.bull,
        trigger: `5-minute close above ${money(priorHigh.price)} (prior-day high)`,
        targets: formatTargets(bullTargets),
        note: bullNote,
      },
      {
        id: 'chop',
        label: 'Chop',
        probability: probabilities.chop,
        trigger: `Holds ${money(priorLow.price)}-${money(priorHigh.price)}${event ? ` into ${event.label}` : ''}`,
        targets: `${money(vwap.price)} (VWAP) both ways`,
        note: chopParts.join(' '),
      },
      {
        id: 'bear',
        label: 'Bear',
        probability: probabilities.bear,
        trigger: `5-minute close below ${money(priorLow.price)} (prior-day low)`,
        targets: formatTargets(bearTargets),
        note: bearNote,
      },
    ],
  };
}

function subtitle(tenAm: boolean): string {
  const wait = tenAm
    ? 'Wait for the 9:30-10:00 range and any 10:00 data before acting.'
    : 'Wait for the 9:30-10:00 range before acting.';
  return `What would confirm each path, and where it points. ${wait}`;
}

function sessionEvent(
  sessionDate: string,
  releases: Array<{ title: string; date: string; timePt: string }>,
  fomcDecisionDates: string[]
): { kind: 'fomc' | 'release'; label: string } | null {
  if (fomcDecisionDates.includes(sessionDate)) return { kind: 'fomc', label: '2:00 pm' };
  const timed = releases
    .filter((release) => release.date === sessionDate)
    .map((release) => ({ release, label: easternLabelFromPacific(release.timePt) }))
    .filter((item): item is { release: (typeof releases)[number]; label: string } => item.label !== null)
    .filter((item) => item.label !== '10:00 am');
  if (timed.length === 0) return null;
  return { kind: 'release', label: timed[0].label };
}

function gapNote(gap: number | null, down: Count, up: Count, side: 'high' | 'low'): string {
  if (gap === null || Math.abs(gap) < 0.01) return '';
  const against = gap < 0;
  const stat = against ? down : up;
  if (stat.total < 4) return '';
  const breakName = side === 'high' ? 'Prior-day high breaks' : 'Prior-day low breaks';
  const gapName = against ? (side === 'high' ? 'against a down gap' : 'with a down gap') : side === 'high' ? 'with an up gap' : 'against an up gap';
  return `${breakName} ${gapName} held ${formatCount(stat)}.`;
}

function rangeNote(
  target: number | undefined,
  atrLevel: number | null,
  vixLevel: number | null,
  side: 'high' | 'low'
): string {
  if (target === undefined) return '';
  const atrName = side === 'high' ? 'ATR range high' : 'ATR range low';
  const vixName = side === 'high' ? 'VIX range high' : 'VIX low';
  const insideVix =
    atrLevel !== null &&
    vixLevel !== null &&
    (side === 'high' ? atrLevel < vixLevel : atrLevel > vixLevel);
  if (atrLevel !== null && vixLevel !== null && Math.abs(target - atrLevel) < 0.05 && insideVix) {
    return `${money(target)} is the ${atrName}, inside the ${vixName} of ${money(vixLevel)}.`;
  }
  const parts: string[] = [];
  if (atrLevel !== null) {
    if (Math.abs(target - atrLevel) < 0.05) parts.push(`${money(target)} is the ${atrName}.`);
    else parts.push(`${money(target)} sits ${target > atrLevel ? 'above' : 'below'} the ${atrName} of ${money(atrLevel)}.`);
  }
  if (vixLevel !== null) {
    if (Math.abs(target - vixLevel) < 0.05) parts.push(`${money(target)} is the ${vixName}.`);
    else {
      const relation = target > vixLevel ? 'above' : 'below';
      const just = Math.abs(target - vixLevel) <= 1 ? 'just ' : '';
      parts.push(`${money(target)} sits ${just}${relation} the ${vixName} of ${money(vixLevel)}.`);
    }
  }
  return parts.join(' ');
}

function formatCount(stat: Count): string {
  const pct = Math.round((stat.held / stat.total) * 100);
  return `${stat.held} of ${stat.total} (${pct}%)`;
}

function formatTargets(prices: number[]): string {
  if (prices.length === 0) return 'No further level in the map';
  if (prices.length === 1) return money(prices[0]);
  return `${money(prices[0])}, then ${money(prices[1])}`;
}

function nextPrices(candidates: number[], extra: number | null, direction: 'up' | 'down' = 'up'): number[] {
  const prices = [...candidates];
  if (extra !== null && !prices.some((price) => Math.abs(price - extra) < 0.15)) prices.push(extra);
  const unique = prices
    .filter((price) => Number.isFinite(price))
    .sort((a, b) => (direction === 'up' ? a - b : b - a));
  const picked: number[] = [];
  for (const price of unique) {
    if (picked.some((existing) => Math.abs(existing - price) < 0.15)) continue;
    picked.push(price);
    if (picked.length === 2) break;
  }
  return picked;
}

function pathCounts(candles: Candle[]): { bull: number; chop: number; bear: number } {
  const counts = { bull: 0, chop: 0, bear: 0 };
  for (let index = 1; index < candles.length; index += 1) {
    const prior = candles[index - 1];
    const day = candles[index];
    if (day.close > prior.high) counts.bull += 1;
    else if (day.close < prior.low) counts.bear += 1;
    else counts.chop += 1;
  }
  return counts;
}

function modelShares(direction: DirectionBias, confidence: number): { bull: number; chop: number; bear: number } {
  if (direction === 'BULLISH') {
    const bull = confidence;
    const bear = Math.round((100 - confidence) * 0.35);
    return { bull, bear, chop: 100 - bull - bear };
  }
  if (direction === 'BEARISH') {
    const bear = confidence;
    const bull = Math.round((100 - confidence) * 0.35);
    return { bear, bull, chop: 100 - bear - bull };
  }
  const chop = confidence;
  const bull = Math.round((100 - confidence) / 2);
  return { bull, chop, bear: 100 - chop - bull };
}

function roundTo100(values: { bull: number; chop: number; bear: number }): { bull: number; chop: number; bear: number } {
  const entries = (['bull', 'chop', 'bear'] as const).map((key) => {
    const raw = Math.max(0, values[key]);
    return { key, floor: Math.floor(raw), fraction: raw - Math.floor(raw) };
  });
  let remainder = 100 - entries.reduce((sum, entry) => sum + entry.floor, 0);
  const order = [...entries].sort((a, b) => b.fraction - a.fraction);
  for (const entry of order) {
    if (remainder <= 0) break;
    entry.floor += 1;
    remainder -= 1;
  }
  return {
    bull: entries.find((entry) => entry.key === 'bull')!.floor,
    chop: entries.find((entry) => entry.key === 'chop')!.floor,
    bear: entries.find((entry) => entry.key === 'bear')!.floor,
  };
}

function money(price: number): string {
  return price.toFixed(2);
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
