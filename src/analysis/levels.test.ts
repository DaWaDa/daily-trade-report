import assert from 'node:assert/strict';
import { test } from 'node:test';
import { IntradayBar } from '../types/trading';
import { instantAtZone, isNyseTradingDay, NEW_YORK_ZONE, nextTradingDay } from '../utils/dates';
import { buildChartLevels, countDirectionalLevels, roundToHalfDollar, sanitizeBars } from './levels';

function tradingDay(): string {
  let cursor = '2026-08-03';
  while (!isNyseTradingDay(cursor)) cursor = nextTradingDay(cursor);
  return cursor;
}

function bar(session: string, hour: number, minute: number, high: number, low: number, close: number): IntradayBar {
  const [year, month, day] = session.split('-').map(Number);
  return {
    time: instantAtZone(NEW_YORK_ZONE, year, month, day, hour, minute).getTime(),
    date: session,
    open: close,
    high,
    low,
    close,
    volume: 1_000,
  };
}

test('half-dollar rounding uses whole and half dollars', () => {
  assert.equal(roundToHalfDollar(741.32), 741.5);
  assert.equal(roundToHalfDollar(736.75), 737);
  assert.equal(roundToHalfDollar(100.24), 100);
  assert.equal(roundToHalfDollar(100.25), 100.5);
});

test('chart levels are four above and four below the last price', () => {
  const session = tradingDay();
  assert.equal(isNyseTradingDay(session), true);

  // Swing highs and lows spaced so each extreme is a strict 2-bar swing.
  // Extra bars wick the same rounded price to rank them by touches.
  const hourly: IntradayBar[] = [
    bar(session, 4, 0, 101.1, 99.2, 101),
    bar(session, 5, 0, 101.2, 98.1, 98.2),
    bar(session, 6, 0, 100.2, 97.1, 97.2),
    bar(session, 7, 0, 100.1, 96.05, 96.2),
    bar(session, 8, 0, 100.2, 95.1, 95.2),
    bar(session, 9, 0, 101.1, 96.1, 100.8),
    bar(session, 10, 0, 103.2, 99.1, 103.1),
    bar(session, 11, 0, 101.2, 98.2, 100.4),
    bar(session, 12, 0, 100.4, 97.2, 99.5),
    bar(session, 13, 0, 104.15, 99.2, 104),
    bar(session, 14, 0, 102.1, 99.4, 101.5),
    bar(session, 15, 0, 101.1, 98.15, 100.2),
    bar(session, 16, 0, 105.2, 99.6, 105),
    bar(session, 17, 0, 103.1, 99.5, 102.4),
    bar(session, 18, 0, 102.2, 99.4, 101.8),
    bar(session, 4, 0, 106.2, 100.2, 106),
    bar(session, 5, 0, 103.05, 99.8, 102.2),
    bar(session, 6, 0, 102.1, 99.2, 101.4),
    bar(session, 7, 0, 101.4, 96.2, 100.6),
    bar(session, 8, 0, 103.1, 99.1, 102.5),
  ];

  // The second session needs its own date or the swings at the join are messy.
  // Keep a single session: the last four bars above reuse morning hours and would
  // collide in time. Rebuild the tail on the next trading day.
  const next = nextTradingDay(session);
  hourly.splice(
    15,
    5,
    bar(next, 4, 0, 106.2, 100.2, 106),
    bar(next, 5, 0, 103.05, 99.8, 102.2),
    bar(next, 6, 0, 102.1, 99.2, 101.4),
    bar(next, 7, 0, 101.2, 99.1, 100.8),
    bar(next, 8, 0, 100.6, 99.2, 100.2)
  );

  const levels = buildChartLevels({
    hourly,
    lastPrice: 100,
    references: [
      { price: 102.1, label: 'PDH' },
      { price: 97.2, label: 'PDL' },
      { price: 99.4, label: 'PDC' },
      { price: 101.2, label: 'PMH' },
      { price: 96.4, label: 'PML' },
    ],
  });

  const counts = countDirectionalLevels(levels, 100);
  assert.equal(levels.length, 8);
  assert.equal(counts.above, 4);
  assert.equal(counts.below, 4);
  assert.ok(levels.every((level) => level.price !== 100));
  assert.ok(levels.some((level) => level.label?.includes('PDH')));
  assert.ok(levels.some((level) => level.label?.includes('PDL')));
  assert.ok(levels.every((level) => Math.abs(level.price * 2 - Math.round(level.price * 2)) < 1e-9));

  const above = levels.filter((level) => level.price > 100).map((level) => level.price);
  const below = levels.filter((level) => level.price < 100).map((level) => level.price);
  assert.deepEqual([...above].sort((a, b) => a - b), [...above].sort((a, b) => a - b));
  assert.ok(Math.min(...above) > 100);
  assert.ok(Math.max(...below) < 100);
});

test('a bad hourly wick does not become a key level', () => {
  const session = tradingDay();
  const hourly: IntradayBar[] = [];
  for (let hour = 4; hour <= 16; hour += 1) {
    const close = 100 + Math.sin(hour) * 0.4;
    hourly.push(bar(session, hour, 0, close + 0.3, close - 0.3, close));
  }
  hourly[8] = bar(session, 12, 0, 100.4, 80, 100.2);
  const levels = buildChartLevels({
    hourly,
    lastPrice: 100,
    references: [],
  });
  assert.equal(countDirectionalLevels(levels, 100).above, 4);
  assert.equal(countDirectionalLevels(levels, 100).below, 4);
  assert.ok(levels.every((level) => level.price > 90));
});

test('a zero-volume print with a huge range is dropped', () => {
  const kept = sanitizeBars([
    { open: 740, high: 741, low: 739, close: 740, volume: 1000 },
    { open: 694, high: 739, low: 694, close: 739, volume: 0 },
  ]);
  assert.equal(kept.length, 1);
  assert.equal(kept[0].close, 740);
});
