import assert from 'node:assert/strict';
import { test } from 'node:test';
import { IntradayBar } from '../types/trading';
import { aggregateIntraday } from './intraday';

test('two 5-minute bars become one 10-minute bar', () => {
  const first: IntradayBar = {
    time: Date.parse('2026-01-05T14:30:00.000Z'),
    date: '2026-01-05',
    open: 100,
    high: 102,
    low: 99,
    close: 101,
    volume: 10,
  };
  const second: IntradayBar = {
    time: Date.parse('2026-01-05T14:35:00.000Z'),
    date: '2026-01-05',
    open: 101,
    high: 103,
    low: 100.5,
    close: 102.5,
    volume: 15,
  };
  const [bar] = aggregateIntraday([first, second], 10);
  assert.equal(bar.open, 100);
  assert.equal(bar.high, 103);
  assert.equal(bar.low, 99);
  assert.equal(bar.close, 102.5);
  assert.equal(bar.volume, 25);
  assert.equal(bar.time, first.time);
});
