import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  blackScholesGreeks,
  buildOptionsPositioning,
  callWall,
  contractDex,
  contractGex,
  gammaFlip,
  normCdf,
  optionsBiasAdjustment,
  optionsNarrative,
  putWall,
  type OptionContract,
  type StrikeExposure,
} from './greeks';

test('normal CDF and at-the-money Black-Scholes greeks', () => {
  assert.ok(Math.abs(normCdf(0) - 0.5) < 1e-4);
  assert.ok(Math.abs(normCdf(0.1) - 0.539827867) < 2e-4);
  const call = blackScholesGreeks({
    spot: 100,
    strike: 100,
    timeYears: 1,
    volatility: 0.2,
    rate: 0,
    dividendYield: 0,
    type: 'call',
  });
  const put = blackScholesGreeks({
    spot: 100,
    strike: 100,
    timeYears: 1,
    volatility: 0.2,
    rate: 0,
    dividendYield: 0,
    type: 'put',
  });
  assert.ok(call);
  assert.ok(put);
  assert.ok(Math.abs(call.delta - 0.539827867) < 2e-3);
  assert.ok(Math.abs(put.delta + 0.460172133) < 2e-3);
  assert.ok(Math.abs(call.gamma - put.gamma) < 1e-12);
  assert.ok(Math.abs(call.gamma - 0.019847627) < 5e-4);
});

test('dealers long calls and short puts: call GEX is positive and put GEX is negative', () => {
  const gamma = 0.02;
  const call = contractGex(gamma, 10, 100, 'call');
  const put = contractGex(gamma, 10, 100, 'put');
  assert.ok(call > 0);
  assert.ok(put < 0);
  assert.equal(call, -put);
  const callDex = contractDex(0.5, 10, 100, 'call');
  const putDex = contractDex(-0.4, 10, 100, 'put');
  assert.ok(callDex > 0);
  assert.ok(putDex > 0);
});

test('missing inputs do not produce greeks', () => {
  assert.equal(
    blackScholesGreeks({
      spot: 100,
      strike: 100,
      timeYears: 0,
      volatility: 0.2,
      rate: 0.04,
      dividendYield: 0.01,
      type: 'call',
    }),
    null
  );
  assert.equal(
    blackScholesGreeks({
      spot: 100,
      strike: 100,
      timeYears: 0.1,
      volatility: 0,
      rate: 0.04,
      dividendYield: 0.01,
      type: 'put',
    }),
    null
  );
});

test('gamma flip, call wall, and put wall', () => {
  const rows: StrikeExposure[] = [
    { strike: 90, callGex: 0, putGex: -40, netGex: -40, callDex: 0, putDex: 10, netDex: 10, callOi: 0, putOi: 500 },
    { strike: 100, callGex: 70, putGex: -10, netGex: 60, callDex: 5, putDex: 4, netDex: 9, callOi: 20, putOi: 15 },
    { strike: 110, callGex: 80, putGex: 0, netGex: 80, callDex: 8, putDex: 0, netDex: 8, callOi: 400, putOi: 0 },
  ];
  const flip = gammaFlip(rows);
  assert.ok(flip !== null && flip > 90 && flip < 100);
  assert.equal(callWall(rows, 95), 110);
  assert.equal(putWall(rows, 105), 90);
});

test('positioning narrative and mean-reversion bias', () => {
  const now = new Date('2026-12-03T13:30:00.000Z');
  const expirationMs = Date.parse('2026-12-03T21:00:00.000Z');
  const contracts: OptionContract[] = [];
  for (const strike of [90, 100, 110]) {
    contracts.push(
      { expiration: '2026-12-03', expirationMs, strike, type: 'call', iv: 0.2, openInterest: strike === 110 ? 500 : 50 },
      { expiration: '2026-12-03', expirationMs, strike, type: 'put', iv: 0.2, openInterest: strike === 90 ? 500 : 40 }
    );
  }
  const positioning = buildOptionsPositioning({
    contracts,
    spot: 100,
    now,
    rate: 0.04,
    dividendYield: 0.01,
    todayEt: '2026-12-03',
  });
  assert.ok(positioning);
  assert.ok(positioning.nearest);
  assert.equal(positioning.nearest.callWall, 110);
  assert.equal(positioning.nearest.putWall, 90);
  assert.match(positioning.narrative, /Positive gamma: expect mean reversion between put wall \$90 and call wall \$110/);
  const below = optionsBiasAdjustment(96, positioning.aggregate);
  const above = optionsBiasAdjustment(108, positioning.aggregate);
  assert.ok(below > 0);
  assert.ok(above < 0);
});
