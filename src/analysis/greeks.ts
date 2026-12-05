/**
 * SPY dealer gamma and delta.
 *
 * Convention: dealers are long calls and short puts (customers sell calls and
 * buy puts). Call gamma is added and put gamma is subtracted. Black-Scholes
 * gamma is the same for a call and a put; the sign comes only from that
 * position assumption.
 *
 * GEX is dollar gamma for a 1% move in the underlying:
 *   sign * gamma * openInterest * 100 * spot^2 * 0.01
 * DEX is dollar delta:
 *   long call:  delta * openInterest * 100 * spot
 *   short put: -delta * openInterest * 100 * spot  (put delta is negative)
 */

export type OptionRight = 'call' | 'put';

export interface OptionChainInput {
  contracts: OptionContract[];
  rate: number;
  dividendYield: number;
  fetchedAt: string;
  spot: number;
}

export interface OptionContract {
  expiration: string;
  /** 4:00 PM America/New_York on the expiration date, unix ms. */
  expirationMs: number;
  strike: number;
  type: OptionRight;
  iv: number;
  openInterest: number;
}

export interface StrikeExposure {
  strike: number;
  callGex: number;
  putGex: number;
  netGex: number;
  callDex: number;
  putDex: number;
  netDex: number;
  callOi: number;
  putOi: number;
}

export interface ExpiryBook {
  expiration: string;
  dte: number;
  netGex: number;
  netDex: number;
  gammaFlip: number | null;
  callWall: number | null;
  putWall: number | null;
  maxPain: number | null;
  byStrike: StrikeExposure[];
}

export interface OptionsPositioning {
  asOf: string;
  spot: number;
  rate: number;
  dividendYield: number;
  /** Human-readable dealer assumption. */
  convention: string;
  nearest: ExpiryBook | null;
  /** All listed expirations through 30 calendar days. */
  aggregate: ExpiryBook | null;
  regime: 'positive' | 'negative' | 'flat';
  narrative: string;
}

export const DEALER_CONVENTION =
  'Dealers long calls and short puts. GEX is dollar gamma per 1% move; DEX is dollar delta.';

const YEAR_MS = 365.25 * 24 * 60 * 60 * 1000;
/** Keep 0DTE gamma finite in the last minutes of the session. */
const MIN_YEAR_FRACTION = 30 / (365.25 * 24 * 60);

export function normPdf(x: number): number {
  return Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
}

/** Standard normal CDF via the Abramowitz-Stegun error-function approximation. */
export function normCdf(x: number): number {
  const a1 = 0.254829592;
  const a2 = -0.284496736;
  const a3 = 1.421413741;
  const a4 = -1.453152027;
  const a5 = 1.061405429;
  const p = 0.3275911;
  const sign = x < 0 ? -1 : 1;
  const abs = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + p * abs);
  const y = 1 - (((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t) * Math.exp(-abs * abs);
  return 0.5 * (1 + sign * y);
}

export function blackScholesGreeks(input: {
  spot: number;
  strike: number;
  timeYears: number;
  volatility: number;
  rate: number;
  dividendYield: number;
  type: OptionRight;
}): { delta: number; gamma: number } | null {
  const { spot, strike, volatility, rate, dividendYield, type } = input;
  const timeYears = input.timeYears;
  if (!(spot > 0) || !(strike > 0) || !(volatility > 0) || !(timeYears > 0)) return null;
  const sqrtT = Math.sqrt(timeYears);
  const d1 = (Math.log(spot / strike) + (rate - dividendYield + (volatility * volatility) / 2) * timeYears) / (volatility * sqrtT);
  const discount = Math.exp(-dividendYield * timeYears);
  const delta = type === 'call' ? discount * normCdf(d1) : discount * (normCdf(d1) - 1);
  const gamma = (discount * normPdf(d1)) / (spot * volatility * sqrtT);
  if (!Number.isFinite(delta) || !Number.isFinite(gamma)) return null;
  return { delta, gamma };
}

/** Dollar gamma of one signed dealer contract for a 1% spot move. */
export function contractGex(gamma: number, openInterest: number, spot: number, type: OptionRight): number {
  const sign = type === 'call' ? 1 : -1;
  return sign * gamma * openInterest * 100 * spot * spot * 0.01;
}

/** Dollar delta of one signed dealer contract. */
export function contractDex(delta: number, openInterest: number, spot: number, type: OptionRight): number {
  const sign = type === 'call' ? 1 : -1;
  return sign * delta * openInterest * 100 * spot;
}

export function gammaFlip(rows: Array<{ strike: number; netGex: number }>, spot?: number): number | null {
  const sorted = [...rows].sort((a, b) => a.strike - b.strike);
  const crosses: number[] = [];
  let cumulative = 0;
  let previousCumulative = 0;
  let previousStrike = sorted[0]?.strike ?? 0;
  for (const row of sorted) {
    cumulative += row.netGex;
    const crossed =
      (previousCumulative < 0 && cumulative >= 0) || (previousCumulative > 0 && cumulative <= 0);
    if (crossed && row.strike !== previousStrike) {
      const span = cumulative - previousCumulative;
      const fraction = span === 0 ? 0 : Math.abs(previousCumulative) / Math.abs(span);
      crosses.push(previousStrike + (row.strike - previousStrike) * fraction);
    }
    previousCumulative = cumulative;
    previousStrike = row.strike;
  }
  if (crosses.length === 0) return null;
  if (spot === undefined) return crosses[0];
  return crosses.reduce((closest, level) => (Math.abs(level - spot) < Math.abs(closest - spot) ? level : closest));
}

export function callWall(rows: StrikeExposure[], spot: number): number | null {
  let bestOi = -Infinity;
  let bestGex = -Infinity;
  let strike: number | null = null;
  for (const row of rows) {
    if (row.strike <= spot || row.callOi <= 0) continue;
    if (row.callOi > bestOi || (row.callOi === bestOi && row.callGex > bestGex)) {
      bestOi = row.callOi;
      bestGex = row.callGex;
      strike = row.strike;
    }
  }
  return strike;
}

export function putWall(rows: StrikeExposure[], spot: number): number | null {
  let bestOi = -Infinity;
  let bestMagnitude = -Infinity;
  let strike: number | null = null;
  for (const row of rows) {
    if (row.strike >= spot || row.putOi <= 0) continue;
    const magnitude = Math.abs(row.putGex);
    if (row.putOi > bestOi || (row.putOi === bestOi && magnitude > bestMagnitude)) {
      bestOi = row.putOi;
      bestMagnitude = magnitude;
      strike = row.strike;
    }
  }
  return strike;
}

export function maxPain(
  contracts: Array<{ strike: number; type: OptionRight; openInterest: number }>,
  strikes: number[]
): number | null {
  if (strikes.length === 0 || contracts.length === 0) return null;
  let bestStrike = strikes[0];
  let bestPain = Number.POSITIVE_INFINITY;
  for (const settle of strikes) {
    let pain = 0;
    for (const contract of contracts) {
      if (contract.type === 'call') pain += Math.max(0, settle - contract.strike) * contract.openInterest;
      else pain += Math.max(0, contract.strike - settle) * contract.openInterest;
    }
    if (pain < bestPain) {
      bestPain = pain;
      bestStrike = settle;
    }
  }
  return bestStrike;
}

function yearFraction(expirationMs: number, nowMs: number): number | null {
  const remaining = expirationMs - nowMs;
  if (remaining <= 0) return null;
  return Math.max(remaining / YEAR_MS, MIN_YEAR_FRACTION);
}

function exposuresFor(
  contracts: OptionContract[],
  spot: number,
  now: Date,
  rate: number,
  dividendYield: number
): StrikeExposure[] {
  const byStrike = new Map<number, StrikeExposure>();
  for (const contract of contracts) {
    const timeYears = yearFraction(contract.expirationMs, now.getTime());
    if (timeYears === null) continue;
    const greeks = blackScholesGreeks({
      spot,
      strike: contract.strike,
      timeYears,
      volatility: contract.iv,
      rate,
      dividendYield,
      type: contract.type,
    });
    if (!greeks) continue;
    const row = byStrike.get(contract.strike) ?? {
      strike: contract.strike,
      callGex: 0,
      putGex: 0,
      netGex: 0,
      callDex: 0,
      putDex: 0,
      netDex: 0,
      callOi: 0,
      putOi: 0,
    };
    const gex = contractGex(greeks.gamma, contract.openInterest, spot, contract.type);
    const dex = contractDex(greeks.delta, contract.openInterest, spot, contract.type);
    if (contract.type === 'call') {
      row.callGex += gex;
      row.callDex += dex;
      row.callOi += contract.openInterest;
    } else {
      row.putGex += gex;
      row.putDex += dex;
      row.putOi += contract.openInterest;
    }
    row.netGex = row.callGex + row.putGex;
    row.netDex = row.callDex + row.putDex;
    byStrike.set(contract.strike, row);
  }
  return Array.from(byStrike.values()).sort((a, b) => a.strike - b.strike);
}

function bookFor(
  contracts: OptionContract[],
  expiration: string,
  dte: number,
  spot: number,
  now: Date,
  rate: number,
  dividendYield: number
): ExpiryBook {
  const rows = exposuresFor(contracts, spot, now, rate, dividendYield);
  const strikes = rows.map((row) => row.strike);
  // Keep the widest ladder the chart can show (±15%) so the range control is not empty.
  const nearMoney = rows.filter((row) => Math.abs(row.strike - spot) / spot <= 0.15);
  return {
    expiration,
    dte,
    netGex: rows.reduce((sum, row) => sum + row.netGex, 0),
    netDex: rows.reduce((sum, row) => sum + row.netDex, 0),
    gammaFlip: gammaFlip(rows, spot),
    callWall: callWall(rows, spot),
    putWall: putWall(rows, spot),
    maxPain: maxPain(contracts, strikes),
    byStrike: nearMoney,
  };
}

export function optionsNarrative(book: ExpiryBook | null): string {
  if (!book) return '';
  const put = book.putWall === null ? 'recent lows' : `$${book.putWall.toFixed(0)}`;
  const call = book.callWall === null ? 'recent highs' : `$${book.callWall.toFixed(0)}`;
  if (book.netGex > 0) {
    return `Positive gamma: expect mean reversion between put wall ${put} and call wall ${call}.`;
  }
  if (book.netGex < 0) {
    return `Negative gamma: dealers hedge with the move, so breaks can extend past put wall ${put} and call wall ${call}.`;
  }
  return 'Gamma is flat: no dealer-gamma edge between the put wall and the call wall.';
}

/** Small score nudge. Positive means more bullish. Mean reversion when gamma is positive. */
export function optionsBiasAdjustment(spot: number, book: ExpiryBook | null): number {
  if (!book || book.callWall === null || book.putWall === null || !(spot > 0)) return 0;
  const middle = (book.callWall + book.putWall) / 2;
  const distance = (middle - spot) / spot;
  if (book.netGex > 0) return clamp(distance * 400, -8, 8);
  if (book.netGex < 0) return clamp(-distance * 300, -8, 8);
  return 0;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function buildOptionsPositioning(input: {
  contracts: OptionContract[];
  spot: number;
  now: Date;
  rate: number;
  dividendYield: number;
  todayEt: string;
}): OptionsPositioning | null {
  const live = input.contracts.filter((contract) => contract.expirationMs > input.now.getTime());
  if (live.length === 0 || !(input.spot > 0)) return null;
  const expirations = Array.from(new Set(live.map((contract) => contract.expiration))).sort();
  const dteFor = (expiration: string) => calendarDte(input.todayEt, expiration);
  const within30 = expirations.filter((expiration) => {
    const dte = dteFor(expiration);
    return dte >= 0 && dte <= 30;
  });
  const nearestExpiration = within30[0] ?? null;
  const nearest = nearestExpiration
    ? bookFor(
        live.filter((contract) => contract.expiration === nearestExpiration),
        nearestExpiration,
        dteFor(nearestExpiration),
        input.spot,
        input.now,
        input.rate,
        input.dividendYield
      )
    : null;
  const aggregateContracts = live.filter((contract) => within30.includes(contract.expiration));
  const aggregate =
    aggregateContracts.length > 0
      ? bookFor(
          aggregateContracts,
          within30[within30.length - 1] ?? nearestExpiration ?? live[0].expiration,
          within30.length > 0 ? dteFor(within30[within30.length - 1]) : 0,
          input.spot,
          input.now,
          input.rate,
          input.dividendYield
        )
      : null;
  const regimeBook = aggregate ?? nearest;
  const net = regimeBook?.netGex ?? 0;
  const regime = net > 0 ? 'positive' : net < 0 ? 'negative' : 'flat';
  return {
    asOf: input.now.toISOString(),
    spot: input.spot,
    rate: input.rate,
    dividendYield: input.dividendYield,
    convention: DEALER_CONVENTION,
    nearest,
    aggregate,
    regime,
    narrative: optionsNarrative(regimeBook),
  };
}

function calendarDte(today: string, expiration: string): number {
  const [y1, m1, d1] = today.split('-').map(Number);
  const [y2, m2, d2] = expiration.split('-').map(Number);
  const start = Date.UTC(y1, m1 - 1, d1);
  const end = Date.UTC(y2, m2 - 1, d2);
  return Math.round((end - start) / 86400000);
}

export function formatExposure(value: number): string {
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(1)}M`;
  if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(0)}K`;
  return `${sign}$${abs.toFixed(0)}`;
}

export interface OptionChartLevel {
  id: string;
  price: number;
  label: string;
  color: string;
}

/** Chart tags for the aggregate book. The chart pins any level that sits outside the session. */
export function optionChartLevels(positioning: OptionsPositioning | null): OptionChartLevel[] {
  const book = positioning?.aggregate ?? positioning?.nearest ?? null;
  if (!book) return [];
  const levels: OptionChartLevel[] = [];
  if (book.callWall !== null) {
    levels.push({ id: 'call-wall', price: book.callWall, label: 'CALL', color: '#C084FC' });
  }
  if (book.putWall !== null) {
    levels.push({ id: 'put-wall', price: book.putWall, label: 'PUT', color: '#FB923C' });
  }
  if (book.gammaFlip !== null) {
    levels.push({ id: 'gamma-flip', price: book.gammaFlip, label: 'FLIP', color: '#F0ABFC' });
  }
  return levels;
}
