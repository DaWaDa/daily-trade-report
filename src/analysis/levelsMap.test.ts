import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Candle, IntradayBar } from '../types/trading';
import { instantAtZone, NEW_YORK_ZONE } from '../utils/dates';
import { buildLevelsMap, clusterPriceZones, layoutMapLevels, PriceTouch } from './levelsMap';

test('nearby highs and lows become one zone and a lone print does not', () => {
  const touches: PriceTouch[] = [
    { price: 100, date: '2026-10-01', kind: 'high' },
    { price: 100.4, date: '2026-10-08', kind: 'low' },
    { price: 100.7, date: '2026-11-02', kind: 'high' },
    { price: 110, date: '2026-11-03', kind: 'high' },
    { price: 120, date: '2026-09-15', kind: 'low' },
    { price: 120.5, date: '2026-10-20', kind: 'low' },
  ];
  const zones = clusterPriceZones(touches, 0.8);
  assert.equal(zones.length, 2);
  const shelf = zones.find((zone) => zone.low === 100);
  assert.ok(shelf);
  assert.equal(shelf.high, 100.7);
  assert.equal(shelf.touches, 3);
  assert.equal(shelf.highs, 2);
  assert.equal(shelf.lows, 1);
  assert.equal(shelf.since, '2026-10-01');
  assert.equal(shelf.anchor, 100.7);
  assert.equal(zones.some((zone) => zone.anchor === 110), false);
});

test('a gap wider than the tolerance starts a new zone', () => {
  const zones = clusterPriceZones(
    [
      { price: 50, date: '2026-10-01', kind: 'high' },
      { price: 50.2, date: '2026-10-02', kind: 'low' },
      { price: 52, date: '2026-10-03', kind: 'high' },
      { price: 52.4, date: '2026-10-04', kind: 'low' },
    ],
    0.8
  );
  assert.equal(zones.length, 2);
  assert.deepEqual(
    zones.map((zone) => zone.touches),
    [2, 2]
  );
});

test('the map marks the 10-day range, prior day, pivot, and a repeated zone', () => {
  const daily: Candle[] = [];
  for (let index = 0; index < 12; index += 1) {
    const day = String(index + 1).padStart(2, '0');
    const date = `2026-11-${day}`;
    const close = 100 + index;
    daily.push({
      date,
      open: close - 0.4,
      high: index % 2 === 0 ? 130 : close + 1,
      low: index % 3 === 0 ? 80 : close - 1,
      close,
      volume: 1_000_000,
    });
  }
  daily.push({ date: '2026-11-13', open: 112, high: 114, low: 110, close: 111, volume: 1_000_000 });
  const session = '2026-11-16';
  const bars: IntradayBar[] = [
    bar('2026-11-13', 10, 0, 113, 111, 112, 2_000),
    bar('2026-11-13', 11, 0, 114, 112, 113, 3_000),
    bar(session, 8, 34, 112.4, 112, 112.2, 500),
  ];
  const levels = buildLevelsMap({ daily, intraday: bars, sessionDate: session });
  const byId = Object.fromEntries(levels.map((level) => [level.id, level]));
  assert.equal(byId['ten-high'].price, 130);
  assert.equal(byId['ten-high'].detail, 'Top of the 10-session range');
  assert.equal(byId['ten-low'].price, 80);
  assert.equal(byId['ten-low'].role, 'support');
  assert.equal(byId['prior-high'].price, 114);
  assert.equal(byId['prior-high'].detail, '2026-11-13 high');
  assert.equal(byId['prior-low'].detail, '2026-11-13 low');
  assert.equal(byId.pivot.role, 'pivot');
  assert.equal(byId.pivot.price, 111);
  assert.equal(byId.pivot.dashed, true);
  assert.equal(byId['expected-open'].role, 'open');
  assert.equal(byId['expected-open'].price, 112.2);
  assert.match(byId['expected-open'].detail, /8:34 ET/);
  assert.ok(byId.vwap.price > 111 && byId.vwap.price < 114);
  const zone = levels.find((level) => level.id.startsWith('zone-'));
  assert.ok(zone);
  assert.match(zone.detail, /daily highs\/lows here since/);
  assert.ok(zone.role === 'resistance' || zone.role === 'support');
});

test('labels move apart while the price lines stay put', () => {
  const placed = layoutMapLevels(
    [
      { id: 'a', price: 100, role: 'resistance', name: 'A', detail: 'a', dashed: false },
      { id: 'b', price: 100.2, role: 'support', name: 'B', detail: 'b', dashed: false },
      { id: 'c', price: 140, role: 'resistance', name: 'C', detail: 'c', dashed: false },
    ],
    220,
    32
  );
  const close = placed.filter((level) => level.id !== 'c');
  assert.ok(Math.abs(close[0].lineY - close[1].lineY) < 8);
  assert.ok(Math.abs(close[0].labelY - close[1].labelY) >= 32);
});

function bar(
  date: string,
  hour: number,
  minute: number,
  high: number,
  low: number,
  close: number,
  volume: number
): IntradayBar {
  const [year, month, day] = date.split('-').map(Number);
  return {
    time: instantAtZone(NEW_YORK_ZONE, year, month, day, hour, minute).getTime(),
    date,
    open: close,
    high,
    low,
    close,
    volume,
  };
}
