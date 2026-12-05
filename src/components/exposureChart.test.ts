import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  axisMoney,
  chartSides,
  exposureDomain,
  exposurePlot,
  formatCount,
  indexAtY,
  labeledStrikes,
  nearestStrikeIndex,
  rowCenterY,
  splitBar,
  strikesInRange,
  xFor,
  yForPrice,
} from './exposureChart';

test('the window keeps strikes inside the selected percent of spot', () => {
  const rows = [{ strike: 700 }, { strike: 735 }, { strike: 790 }, { strike: 850 }];
  assert.deepEqual(
    strikesInRange(rows, 735, 0.08).map((row) => row.strike),
    [700, 735, 790]
  );
});

test('higher strikes sit above lower strikes and the top row is the highest', () => {
  const plot = exposurePlot(4, 320, 4, { min: -10, max: 10 });
  assert.ok(rowCenterY(plot, 3, 4) < rowCenterY(plot, 0, 4));
  assert.equal(indexAtY(plot.padTop + 1, plot, 4), 3);
  assert.equal(indexAtY(plot.padTop + 4 * 3 + 1, plot, 4), 0);
  assert.equal(nearestStrikeIndex([730, 735, 740], 735.2), 1);
});

test('a price between strikes lands between their rows', () => {
  const plot = exposurePlot(3, 320, 10, { min: -1, max: 1 });
  const strikes = [700, 710, 720];
  const mid = yForPrice(plot, strikes, 705);
  const low = yForPrice(plot, strikes, 700);
  const high = yForPrice(plot, strikes, 710);
  assert.ok(mid !== null && low !== null && high !== null);
  assert.ok(high < mid && mid < low);
  assert.equal(yForPrice(plot, strikes, 690), null);
});

test('put extends left of zero, call extends right, and the dot sits on the net', () => {
  const domain = exposureDomain([{ call: 50, put: -80, net: -30 }]);
  const plot = exposurePlot(1, 320, 4, domain);
  const y = rowCenterY(plot, 0, 1);
  const bar = splitBar(plot, y, 50, -80, -30);
  const zero = xFor(plot, 0);
  assert.ok(bar.put.x < zero - 1);
  assert.ok(Math.abs(bar.put.x + bar.put.width - zero) < 0.8);
  assert.ok(bar.call.x >= zero - 0.8);
  assert.ok(bar.call.width > 1);
  assert.ok(bar.dot.cx < zero);
  assert.ok(domain.min < 0 && domain.max > 0);
  assert.ok(domain.ticks.includes(0));
});

test('a positive put value is drawn and labeled on the left', () => {
  assert.deepEqual(chartSides(10, -4), { call: 10, put: -4, net: 6 });
  assert.deepEqual(chartSides(10, 4), { call: 10, put: -4, net: 6 });
});

test('strike labels are every five points and axis text uses signed millions', () => {
  assert.deepEqual(labeledStrikes([698, 700, 705, 706]), [700, 705]);
  assert.equal(axisMoney(0), '$0');
  assert.equal(axisMoney(-500e6), '−$500M');
  assert.equal(axisMoney(250e6), '$250M');
  assert.equal(axisMoney(1.5e9), '$1.5B');
  assert.equal(formatCount(3500), '3.5k');
  assert.equal(formatCount(3300), '3.3k');
});
