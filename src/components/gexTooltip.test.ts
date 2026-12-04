import assert from 'node:assert/strict';
import { test } from 'node:test';
import { barBox, barIndexAt, gexLadder, ladderIndexAt, splitPriceMarkers, tooltipOrigin, yForStrike } from './gexTooltip';

test('bar hit testing uses the row under the pointer', () => {
  assert.equal(barIndexAt(10, 8, 10, 4), 0);
  assert.equal(barIndexAt(19.9, 8, 10, 4), 1);
  assert.equal(barIndexAt(7, 8, 10, 4), null);
  assert.equal(barIndexAt(48, 8, 10, 4), null);
  assert.equal(barIndexAt(Number.NaN, 8, 10, 4), null);
});

test('the top of the ladder is the highest strike', () => {
  const ladder = gexLadder(4, 320, 20);
  assert.equal(ladderIndexAt(ladder.padTop + 1, ladder, 4), 3);
  assert.equal(ladderIndexAt(ladder.padTop + 20 * 3 + 1, ladder, 4), 0);
  assert.ok(ladder.zeroX > ladder.plotLeft);
  assert.ok(ladder.zeroX < ladder.plotRight);
});

test('higher strikes sit above lower strikes', () => {
  const ladder = gexLadder(3, 320, 20);
  const strikes = [700, 710, 720];
  const y700 = yForStrike(ladder, strikes, 700);
  const y710 = yForStrike(ladder, strikes, 710);
  const y705 = yForStrike(ladder, strikes, 705);
  assert.ok(y710 !== null && y700 !== null && y705 !== null);
  assert.ok(y710 < y705 && y705 < y700);
  assert.equal(yForStrike(ladder, strikes, 690), null);
  assert.equal(yForStrike(ladder, strikes, 730), null);
});

test('positive bars grow right from zero and negative bars grow left', () => {
  const ladder = gexLadder(2, 320, 20);
  const positive = barBox(ladder, 1, 2, 100, 100);
  const negative = barBox(ladder, 0, 2, -50, 100);
  assert.equal(positive.x, ladder.zeroX);
  assert.ok(positive.x + positive.width <= ladder.plotRight + 0.01);
  assert.ok(negative.x >= ladder.plotLeft - 0.01);
  assert.ok(Math.abs(negative.x + negative.width - ladder.zeroX) < 0.01);
  assert.ok(positive.width > negative.width);
  assert.ok(positive.y < negative.y);
});

test('walls outside the strike window are split from prices inside it', () => {
  const split = splitPriceMarkers(
    [
      { id: 'spot', price: 735 },
      { id: 'call', price: 775 },
      { id: 'put', price: 660 },
    ],
    699,
    772
  );
  assert.deepEqual(split.inside.map((marker) => marker.id), ['spot']);
  assert.deepEqual(split.above.map((marker) => marker.id), ['call']);
  assert.deepEqual(split.below.map((marker) => marker.id), ['put']);
});

test('a positive bar tip sits on the empty side of zero', () => {
  const placed = tooltipOrigin({
    rowCenter: 80,
    zeroX: 180,
    positive: true,
    tipWidth: 140,
    tipHeight: 58,
    chartWidth: 360,
    chartHeight: 400,
  });
  assert.ok(placed.left + 140 <= 180);
  assert.ok(placed.top >= 4);
  assert.ok(placed.top + 58 <= 396);
});

test('a negative bar tip sits to the right of zero', () => {
  const placed = tooltipOrigin({
    rowCenter: 200,
    zeroX: 160,
    positive: false,
    tipWidth: 140,
    tipHeight: 58,
    chartWidth: 360,
    chartHeight: 400,
  });
  assert.ok(placed.left >= 160);
  assert.ok(placed.left + 140 <= 356);
});

test('a tip near the top or a crowded left side stays inside the chart', () => {
  const top = tooltipOrigin({
    rowCenter: 8,
    zeroX: 180,
    positive: false,
    tipWidth: 140,
    tipHeight: 58,
    chartWidth: 360,
    chartHeight: 400,
  });
  assert.equal(top.top, 8);

  const crowded = tooltipOrigin({
    rowCenter: 40,
    zeroX: 50,
    positive: true,
    tipWidth: 140,
    tipHeight: 58,
    chartWidth: 320,
    chartHeight: 200,
  });
  assert.equal(crowded.left, 8);
  assert.ok(crowded.top + 58 <= 196);
});
