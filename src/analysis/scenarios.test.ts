import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Candle, IntradayBar } from '../types/trading';
import { instantAtZone, NEW_YORK_ZONE } from '../utils/dates';
import { vixExpectedMove } from './levelsMap';
import {
  averageTrueRange,
  buildScenarioCard,
  easternLabelFromPacific,
  gapBreakStats,
  openingRangeFailures,
  scenarioProbabilities,
} from './scenarios';

test('probabilities blend the forecast with how often closes left the prior range', () => {
  const bearish = scenarioProbabilities('BEARISH', 70, { bull: 10, chop: 50, bear: 40 });
  assert.equal(bearish.bull + bearish.chop + bearish.bear, 100);
  assert.ok(bearish.bear > bearish.bull);
  const neutral = scenarioProbabilities('NEUTRAL', 60, { bull: 0, chop: 0, bear: 0 });
  assert.equal(neutral.bull + neutral.chop + neutral.bear, 100);
  assert.ok(neutral.chop > neutral.bull);
  assert.ok(neutral.chop > neutral.bear);
});

test('a down-gap high break is counted only when the close stays above', () => {
  const candles = [
    day('2026-01-02', 100, 102, 99, 101),
    day('2026-01-05', 100, 103, 98, 102.5),
    day('2026-01-06', 100, 104, 97, 101),
    day('2026-01-07', 102, 105, 101, 104),
    day('2026-01-08', 103, 106, 102, 103.5),
  ];
  const stats = gapBreakStats(candles);
  assert.equal(stats.downGapHighBreak.total >= 1, true);
  assert.ok(stats.downGapHighBreak.held <= stats.downGapHighBreak.total);
});

test('an opening-range break that returns inside 30 minutes is a failure', () => {
  const bars = session('2026-03-02', [
    [9, 30, 101],
    [9, 35, 100.5],
    [9, 40, 100.8],
    [9, 45, 100.6],
    [9, 50, 100.7],
    [9, 55, 100.4],
    [10, 0, 102],
    [10, 5, 101.8],
    [10, 10, 101.5],
    [10, 15, 100.8],
    [10, 20, 100.6],
    [10, 25, 100.7],
    [10, 30, 100.5],
  ]);
  const held = session('2026-03-03', [
    [9, 30, 101],
    [9, 35, 100.5],
    [9, 40, 100.8],
    [9, 45, 100.6],
    [9, 50, 100.7],
    [9, 55, 100.4],
    [10, 0, 102],
    [10, 5, 102.2],
    [10, 10, 102.4],
    [10, 15, 102.1],
    [10, 20, 102.3],
    [10, 25, 102.5],
    [10, 30, 102.4],
  ]);
  const stats = openingRangeFailures([...bars, ...held]);
  assert.equal(stats.total, 2);
  assert.equal(stats.held, 1);
});

test('the card uses prior-day levels, a 10:00 release, and a Fed decision', () => {
  const daily: Candle[] = [];
  for (let index = 0; index < 20; index += 1) {
    const close = 100 + index * 0.4;
    daily.push(day(`2026-10-${String(index + 1).padStart(2, '0')}`, close - 0.2, close + 1.2, close - 1.1, close));
  }
  const prior = daily[daily.length - 1];
  const bars = [
    bar('2026-10-20', 10, 0, prior.high, prior.low, prior.close, 1000),
    bar('2026-10-21', 8, 15, prior.close + 0.4, prior.close, prior.close + 0.2, 400),
  ];
  const card = buildScenarioCard({
    daily,
    intraday: bars,
    sessionDate: '2026-10-21',
    direction: 'BEARISH',
    confidence: 64,
    releases: [{ title: 'CPI', date: '2026-10-21', timePt: '7:00 AM PT' }],
    fomcDecisionDates: ['2026-10-21'],
  });
  assert.ok(card);
  assert.match(card.subtitle, /10:00 data/);
  assert.equal(card.paths[0].probability + card.paths[1].probability + card.paths[2].probability, 100);
  assert.match(card.paths[2].trigger, /prior-day low/);
  assert.match(card.paths[1].trigger, /into 2:00 pm/);
  assert.match(card.paths[1].targets, /VWAP/);
  assert.match(card.paths[1].note, /Fed decision/);
  const withoutVix = card.paths.map((path) => path.note).join(' ');
  assert.equal(withoutVix.includes('VIX'), false);
  const withVix = buildScenarioCard({
    daily,
    intraday: bars,
    sessionDate: '2026-10-21',
    direction: 'BEARISH',
    confidence: 64,
    vixClose: 16,
  });
  assert.match(withVix?.paths[0].note ?? '', /VIX range high/);
  assert.match(withVix?.paths[2].note ?? '', /VIX low/);
  const band = vixExpectedMove(100, Math.sqrt(252));
  assert.ok(band);
  assert.ok(Math.abs(band.move - 1) < 1e-9);
  assert.equal(easternLabelFromPacific('7:00 AM PT'), '10:00 am');
  assert.equal(easternLabelFromPacific('11:00 AM PT'), '2:00 pm');
  const atr = averageTrueRange(daily);
  assert.ok(atr && atr > 0);
});

function day(date: string, open: number, high: number, low: number, close: number): Candle {
  return { date, open, high, low, close, volume: 1_000_000 };
}

function bar(date: string, hour: number, minute: number, high: number, low: number, close: number, volume: number): IntradayBar {
  const [year, month, dayOfMonth] = date.split('-').map(Number);
  return {
    time: instantAtZone(NEW_YORK_ZONE, year, month, dayOfMonth, hour, minute).getTime(),
    date,
    open: close,
    high,
    low,
    close,
    volume,
  };
}

function session(date: string, prints: Array<[number, number, number]>): IntradayBar[] {
  return prints.map(([hour, minute, close]) => bar(date, hour, minute, close + 0.2, close - 0.2, close, 1000));
}
