import assert from 'node:assert/strict';
import { test } from 'node:test';
import { barIndexAt, tooltipOrigin } from './gexTooltip';

test('bar hit testing uses the column under the pointer', () => {
  assert.equal(barIndexAt(10, 8, 10, 4), 0);
  assert.equal(barIndexAt(19.9, 8, 10, 4), 1);
  assert.equal(barIndexAt(7, 8, 10, 4), null);
  assert.equal(barIndexAt(48, 8, 10, 4), null);
  assert.equal(barIndexAt(Number.NaN, 8, 10, 4), null);
});

test('tooltip stays inside the chart near either edge', () => {
  const left = tooltipOrigin({
    barCenter: 6,
    barTop: 40,
    barBottom: 80,
    positive: true,
    tipWidth: 140,
    tipHeight: 58,
    chartWidth: 320,
    chartHeight: 168,
  });
  assert.equal(left.left, 4);
  assert.ok(left.top >= 4);
  assert.ok(left.top + 58 <= 164);

  const right = tooltipOrigin({
    barCenter: 310,
    barTop: 20,
    barBottom: 70,
    positive: false,
    tipWidth: 140,
    tipHeight: 58,
    chartWidth: 320,
    chartHeight: 168,
  });
  assert.equal(right.left, 320 - 140 - 4);
  assert.ok(right.top + 58 <= 164);
});

test('a positive bar tip flips below when it would leave the top', () => {
  const placed = tooltipOrigin({
    barCenter: 160,
    barTop: 8,
    barBottom: 70,
    positive: true,
    tipWidth: 140,
    tipHeight: 58,
    chartWidth: 320,
    chartHeight: 168,
  });
  assert.ok(placed.top >= 70);
});
