import {
  Candle,
  DailyAssessment,
  DetectedPattern,
  DirectionBias,
  ForecastResult,
  KeyLevel,
  PatternBias,
  PatternFrequency,
  PatternType,
} from '../types/trading';
import { formatDisplayDate, isRegularSessionClosed, nextTradingDay } from '../utils/dates';

interface SwingPoint {
  index: number;
  date: string;
  price: number;
  kind: 'high' | 'low';
}

export function findSwings(candles: Candle[], lookback = 3): SwingPoint[] {
  const swings: SwingPoint[] = [];
  if (candles.length < lookback * 2 + 1) return swings;

  for (let i = lookback; i < candles.length - lookback; i++) {
    const current = candles[i];
    let isSwingHigh = true;
    let isSwingLow = true;

    for (let j = i - lookback; j <= i + lookback; j++) {
      if (j === i) continue;
      if (candles[j].high >= current.high) isSwingHigh = false;
      if (candles[j].low <= current.low) isSwingLow = false;
    }

    if (isSwingHigh) {
      swings.push({ index: i, date: current.date, price: current.high, kind: 'high' });
    }
    if (isSwingLow) {
      swings.push({ index: i, date: current.date, price: current.low, kind: 'low' });
    }
  }

  return swings;
}

export function detectKeyLevels(candles: Candle[], maxLevels = 8): KeyLevel[] {
  if (candles.length === 0) return [];
  const currentPrice = candles[candles.length - 1].close;
  const swings = findSwings(candles, 3);
  const tolerancePct = 0.0085; // 0.85% clustering band

  interface Cluster {
    prices: number[];
    dates: string[];
  }

  const clusters: Cluster[] = [];

  for (const s of swings) {
    let matched = false;
    for (const cluster of clusters) {
      const avg = cluster.prices.reduce((a, b) => a + b, 0) / cluster.prices.length;
      if (Math.abs(s.price - avg) / avg <= tolerancePct) {
        cluster.prices.push(s.price);
        cluster.dates.push(s.date);
        matched = true;
        break;
      }
    }
    if (!matched) {
      clusters.push({ prices: [s.price], dates: [s.date] });
    }
  }

  // Also count extra candle wick touches near each cluster
  const levels: KeyLevel[] = clusters
    .map((cluster, idx) => {
      const avgPrice = cluster.prices.reduce((a, b) => a + b, 0) / cluster.prices.length;
      const roundedPrice = Number(avgPrice.toFixed(2));
      let extraTouches = 0;
      let lastTouchedDate = cluster.dates[cluster.dates.length - 1];

      for (const c of candles) {
        const highDist = Math.abs(c.high - roundedPrice) / roundedPrice;
        const lowDist = Math.abs(c.low - roundedPrice) / roundedPrice;
        if (highDist <= 0.004 || lowDist <= 0.004) {
          extraTouches++;
          if (c.date > lastTouchedDate) lastTouchedDate = c.date;
        }
      }

      const touches = Math.max(cluster.prices.length, Math.min(extraTouches, 12));
      const strength = Math.min(100, Math.round(35 + touches * 11));

      return {
        id: `lvl-${roundedPrice}-${idx}`,
        price: roundedPrice,
        type: roundedPrice <= currentPrice ? ('support' as const) : ('resistance' as const),
        touches,
        strength,
        lastTouchedDate,
      };
    })
    .filter((l) => l.touches >= 2)
    .sort((a, b) => b.strength - a.strength)
    .slice(0, maxLevels)
    .sort((a, b) => b.price - a.price);

  return levels;
}

/**
 * Incrementally updates archived Key Levels when a new trading day arrives,
 * without re-running the full 6-month clustering scan.
 */
export function updateKeyLevelsIncrementally(
  existingLevels: KeyLevel[],
  newCandle: Candle
): KeyLevel[] {
  const currentPrice = newCandle.close;
  return existingLevels
    .map((level) => {
      const touched =
        (newCandle.low <= level.price * 1.004 && newCandle.high >= level.price * 0.996);
      const touches = touched ? level.touches + 1 : level.touches;
      const strength = Math.min(100, Math.round(35 + touches * 11));
      return {
        ...level,
        type: level.price <= currentPrice ? ('support' as const) : ('resistance' as const),
        touches,
        strength,
        lastTouchedDate: touched ? newCandle.date : level.lastTouchedDate,
      };
    })
    .sort((a, b) => b.price - a.price);
}

export function detectPatterns(candles: Candle[]): DetectedPattern[] {
  if (candles.length < 15) return [];

  const swings = findSwings(candles, 3);
  const highs = swings.filter((s) => s.kind === 'high');
  const lows = swings.filter((s) => s.kind === 'low');
  const patterns: DetectedPattern[] = [];

  const addUnique = (p: DetectedPattern) => {
    const exists = patterns.some(
      (existing) => existing.type === p.type && existing.endDate === p.endDate
    );
    if (!exists) patterns.push(p);
  };

  // 1. Double Top
  for (let i = 0; i < highs.length - 1; i++) {
    const h1 = highs[i];
    const h2 = highs[i + 1];
    const barGap = h2.index - h1.index;
    if (barGap < 5 || barGap > 40) continue;

    const priceDiffPct = Math.abs(h1.price - h2.price) / h1.price;
    if (priceDiffPct > 0.015) continue;

    const valleyBetween = lows.find((l) => l.index > h1.index && l.index < h2.index);
    if (!valleyBetween) continue;
    const pullbackPct = (Math.min(h1.price, h2.price) - valleyBetween.price) / h1.price;
    if (pullbackPct < 0.015) continue;

    const confidence = Math.min(92, Math.round(68 + (0.015 - priceDiffPct) * 1000 + pullbackPct * 180));
    addUnique({
      id: `dt-${h1.date}-${h2.date}`,
      type: 'Double Top',
      bias: 'bearish',
      startDate: h1.date,
      endDate: h2.date,
      confidence,
      keyPrice: Number(valleyBetween.price.toFixed(2)),
      description: `Two peaks near $${((h1.price + h2.price) / 2).toFixed(2)} with neckline at $${valleyBetween.price.toFixed(2)}.`,
    });
  }

  // 2. Double Bottom
  for (let i = 0; i < lows.length - 1; i++) {
    const l1 = lows[i];
    const l2 = lows[i + 1];
    const barGap = l2.index - l1.index;
    if (barGap < 5 || barGap > 40) continue;

    const priceDiffPct = Math.abs(l1.price - l2.price) / l1.price;
    if (priceDiffPct > 0.015) continue;

    const peakBetween = highs.find((h) => h.index > l1.index && h.index < l2.index);
    if (!peakBetween) continue;
    const bouncePct = (peakBetween.price - Math.max(l1.price, l2.price)) / l1.price;
    if (bouncePct < 0.015) continue;

    const confidence = Math.min(92, Math.round(68 + (0.015 - priceDiffPct) * 1000 + bouncePct * 180));
    addUnique({
      id: `db-${l1.date}-${l2.date}`,
      type: 'Double Bottom',
      bias: 'bullish',
      startDate: l1.date,
      endDate: l2.date,
      confidence,
      keyPrice: Number(peakBetween.price.toFixed(2)),
      description: `Two troughs near $${((l1.price + l2.price) / 2).toFixed(2)} with breakout neckline at $${peakBetween.price.toFixed(2)}.`,
    });
  }

  // 3. Head and Shoulders
  for (let i = 0; i < highs.length - 2; i++) {
    const ls = highs[i];
    const head = highs[i + 1];
    const rs = highs[i + 2];
    if (rs.index - ls.index > 55) continue;

    const headHigher = head.price > ls.price * 1.012 && head.price > rs.price * 1.012;
    const shouldersAligned = Math.abs(ls.price - rs.price) / ls.price <= 0.02;
    if (!headHigher || !shouldersAligned) continue;

    const neckLow = lows.find((l) => l.index > ls.index && l.index < rs.index);
    const neckline = neckLow ? neckLow.price : Math.min(ls.price, rs.price) * 0.97;

    addUnique({
      id: `hs-${ls.date}-${rs.date}`,
      type: 'Head and Shoulders',
      bias: 'bearish',
      startDate: ls.date,
      endDate: rs.date,
      confidence: 80,
      keyPrice: Number(neckline.toFixed(2)),
      description: `Head at $${head.price.toFixed(2)} flanked by shoulders near $${((ls.price + rs.price) / 2).toFixed(2)}.`,
    });
  }

  // 4. Inverse Head and Shoulders
  for (let i = 0; i < lows.length - 2; i++) {
    const ls = lows[i];
    const head = lows[i + 1];
    const rs = lows[i + 2];
    if (rs.index - ls.index > 55) continue;

    const headLower = head.price < ls.price * 0.988 && head.price < rs.price * 0.988;
    const shouldersAligned = Math.abs(ls.price - rs.price) / ls.price <= 0.02;
    if (!headLower || !shouldersAligned) continue;

    const neckHigh = highs.find((h) => h.index > ls.index && h.index < rs.index);
    const neckline = neckHigh ? neckHigh.price : Math.max(ls.price, rs.price) * 1.03;

    addUnique({
      id: `ihs-${ls.date}-${rs.date}`,
      type: 'Inverse Head and Shoulders',
      bias: 'bullish',
      startDate: ls.date,
      endDate: rs.date,
      confidence: 80,
      keyPrice: Number(neckline.toFixed(2)),
      description: `Inverse head at $${head.price.toFixed(2)} with neckline near $${neckline.toFixed(2)}.`,
    });
  }

  // 5. Ascending & Descending Triangles
  for (let i = 0; i < highs.length - 1; i++) {
    const h1 = highs[i];
    const h2 = highs[i + 1];
    const flatTop = Math.abs(h1.price - h2.price) / h1.price <= 0.012;
    const innerLows = lows.filter((l) => l.index > h1.index - 4 && l.index < h2.index + 4);
    if (flatTop && innerLows.length >= 2) {
      const firstLow = innerLows[0];
      const lastLow = innerLows[innerLows.length - 1];
      if (lastLow.price > firstLow.price * 1.012) {
        addUnique({
          id: `at-${h1.date}-${h2.date}`,
          type: 'Ascending Triangle',
          bias: 'bullish',
          startDate: h1.date,
          endDate: h2.date,
          confidence: 74,
          keyPrice: Number(((h1.price + h2.price) / 2).toFixed(2)),
          description: `Rising lows pressing into flat resistance near $${((h1.price + h2.price) / 2).toFixed(2)}.`,
        });
      }
    }
  }

  for (let i = 0; i < lows.length - 1; i++) {
    const l1 = lows[i];
    const l2 = lows[i + 1];
    const flatBottom = Math.abs(l1.price - l2.price) / l1.price <= 0.012;
    const innerHighs = highs.filter((h) => h.index > l1.index - 4 && h.index < l2.index + 4);
    if (flatBottom && innerHighs.length >= 2) {
      const firstHigh = innerHighs[0];
      const lastHigh = innerHighs[innerHighs.length - 1];
      if (lastHigh.price < firstHigh.price * 0.988) {
        addUnique({
          id: `dtri-${l1.date}-${l2.date}`,
          type: 'Descending Triangle',
          bias: 'bearish',
          startDate: l1.date,
          endDate: l2.date,
          confidence: 74,
          keyPrice: Number(((l1.price + l2.price) / 2).toFixed(2)),
          description: `Lower highs pressing into flat support near $${((l1.price + l2.price) / 2).toFixed(2)}.`,
        });
      }
    }
  }

  // 6. Bull Flag & Bear Flag (sliding impulse + consolidation check)
  for (let i = 10; i < candles.length - 6; i += 5) {
    const poleStart = candles[i - 8];
    const poleEnd = candles[i];
    const flagEnd = candles[i + 5];

    const poleMovePct = (poleEnd.close - poleStart.close) / poleStart.close;
    const flagMovePct = (flagEnd.close - poleEnd.close) / poleEnd.close;

    if (poleMovePct >= 0.032 && flagMovePct <= -0.004 && flagMovePct >= -0.022) {
      addUnique({
        id: `bflag-${poleStart.date}-${flagEnd.date}`,
        type: 'Bull Flag',
        bias: 'bullish',
        startDate: poleStart.date,
        endDate: flagEnd.date,
        confidence: 72,
        keyPrice: Number(poleEnd.high.toFixed(2)),
        description: `Strong +${(poleMovePct * 100).toFixed(1)}% rally followed by controlled consolidation.`,
      });
    } else if (poleMovePct <= -0.032 && flagMovePct >= 0.004 && flagMovePct <= 0.022) {
      addUnique({
        id: `bearflag-${poleStart.date}-${flagEnd.date}`,
        type: 'Bear Flag',
        bias: 'bearish',
        startDate: poleStart.date,
        endDate: flagEnd.date,
        confidence: 72,
        keyPrice: Number(poleEnd.low.toFixed(2)),
        description: `Sharp ${(poleMovePct * 100).toFixed(1)}% drop followed by weak counter-trend bounce.`,
      });
    }
  }

  return patterns.sort((a, b) => b.endDate.localeCompare(a.endDate));
}

export function computePatternFrequencies(patterns: DetectedPattern[]): PatternFrequency[] {
  const map = new Map<
    PatternType,
    { count: number; bias: PatternBias; lastSeenDate: string }
  >();

  for (const p of patterns) {
    const existing = map.get(p.type);
    if (!existing) {
      map.set(p.type, { count: 1, bias: p.bias, lastSeenDate: p.endDate });
    } else {
      existing.count += 1;
      if (p.endDate > existing.lastSeenDate) {
        existing.lastSeenDate = p.endDate;
      }
    }
  }

  return Array.from(map.entries())
    .map(([type, info]) => ({
      type,
      count: info.count,
      bias: info.bias,
      lastSeenDate: info.lastSeenDate,
    }))
    .sort((a, b) => b.count - a.count || b.lastSeenDate.localeCompare(a.lastSeenDate));
}

export function calculateSMA(candles: Candle[], period: number): number | null {
  if (candles.length < period) return null;
  const slice = candles.slice(candles.length - period);
  const sum = slice.reduce((acc, c) => acc + c.close, 0);
  return Number((sum / period).toFixed(2));
}

export function calculateRSI(candles: Candle[], period = 14): number | null {
  if (candles.length <= period) return null;
  let gains = 0;
  let losses = 0;

  for (let i = candles.length - period; i < candles.length; i++) {
    const diff = candles[i].close - candles[i - 1].close;
    if (diff >= 0) gains += diff;
    else losses += Math.abs(diff);
  }

  const avgGain = gains / period;
  const avgLoss = losses / period;
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return Number((100 - 100 / (1 + rs)).toFixed(1));
}

export function buildDailyAssessment(
  candles: Candle[],
  keyLevels: KeyLevel[],
  patterns: DetectedPattern[],
  isIncremental: boolean,
  forecastDateOverride?: string,
  optionsContext?: { adjustment: number; narrative: string }
): DailyAssessment {
  const latest = candles[candles.length - 1];
  const prev = candles.length > 1 ? candles[candles.length - 2] : latest;
  const dailyChangePct = Number(
    (((latest.close - prev.close) / prev.close) * 100).toFixed(2)
  );

  const sma20 = calculateSMA(candles, 20);
  const sma50 = calculateSMA(candles, 50);
  const rsi14 = calculateRSI(candles, 14);

  let score = 0;
  const reasons: string[] = [];

  // Trend alignment
  if (sma20 !== null) {
    if (latest.close > sma20) {
      score += 20;
      reasons.push(`Price ($${latest.close.toFixed(2)}) is above 20-day SMA ($${sma20.toFixed(2)}).`);
    } else {
      score -= 20;
      reasons.push(`Price ($${latest.close.toFixed(2)}) is below 20-day SMA ($${sma20.toFixed(2)}).`);
    }
  }

  if (sma20 !== null && sma50 !== null) {
    if (sma20 > sma50) {
      score += 18;
      reasons.push(`Bullish medium-term structure: 20 SMA ($${sma20.toFixed(2)}) > 50 SMA ($${sma50.toFixed(2)}).`);
    } else {
      score -= 18;
      reasons.push(`Bearish medium-term structure: 20 SMA ($${sma20.toFixed(2)}) < 50 SMA ($${sma50.toFixed(2)}).`);
    }
  }

  // RSI momentum
  if (rsi14 !== null) {
    if (rsi14 >= 55 && rsi14 <= 70) {
      score += 14;
      reasons.push(`RSI(14) at ${rsi14} shows healthy bullish momentum.`);
    } else if (rsi14 > 70) {
      score -= 8;
      reasons.push(`RSI(14) at ${rsi14} is overbought — watch for pullback.`);
    } else if (rsi14 <= 45 && rsi14 >= 30) {
      score -= 14;
      reasons.push(`RSI(14) at ${rsi14} reflects bearish momentum.`);
    } else if (rsi14 < 30) {
      score += 8;
      reasons.push(`RSI(14) at ${rsi14} is oversold — potential bounce zone.`);
    } else {
      reasons.push(`RSI(14) at ${rsi14} is in neutral territory.`);
    }
  }

  // Nearest Support & Resistance
  const supports = keyLevels
    .filter((l) => l.price <= latest.close)
    .sort((a, b) => b.price - a.price);
  const resistances = keyLevels
    .filter((l) => l.price > latest.close)
    .sort((a, b) => a.price - b.price);

  const nearestSupport = supports[0]?.price ?? null;
  const nearestResistance = resistances[0]?.price ?? null;

  if (nearestSupport !== null) {
    const distPct = ((latest.close - nearestSupport) / latest.close) * 100;
    if (distPct <= 1.2) {
      score += 12;
      reasons.push(`Holding near key support at $${nearestSupport.toFixed(2)} (${distPct.toFixed(2)}% below).`);
    }
  }
  if (nearestResistance !== null) {
    const distPct = ((nearestResistance - latest.close) / latest.close) * 100;
    if (distPct <= 1.2) {
      score -= 12;
      reasons.push(`Approaching key resistance at $${nearestResistance.toFixed(2)} (${distPct.toFixed(2)}% above).`);
    }
  }

  // Recent patterns (last 25 trading days)
  const cutoffIndex = Math.max(0, candles.length - 25);
  const cutoffDate = candles[cutoffIndex].date;
  const recentPatterns = patterns.filter((p) => p.endDate >= cutoffDate).slice(0, 3);
  const activePatterns = recentPatterns.map((p) => p.type);

  for (const p of recentPatterns) {
    const weight = p.bias === 'bullish' ? 14 : -14;
    score += weight;
    reasons.push(`Recent ${p.type} (${p.bias}) completed ${p.endDate} near $${p.keyPrice.toFixed(2)}.`);
  }

  if (optionsContext && optionsContext.narrative) {
    score += optionsContext.adjustment;
    reasons.push(optionsContext.narrative);
  }

  let direction: DirectionBias = 'NEUTRAL';
  if (score >= 15) direction = 'BULLISH';
  else if (score <= -15) direction = 'BEARISH';

  const confidence = Math.min(94, Math.max(52, Math.round(52 + Math.abs(score) * 0.6)));
  const forecastDate = forecastDateOverride ?? nextTradingDay(latest.date);
  const forecastLabel = formatDisplayDate(forecastDate);
  const supportLabel = nearestSupport ? `$${nearestSupport.toFixed(2)}` : 'recent lows';
  const resistanceLabel = nearestResistance ? `$${nearestResistance.toFixed(2)}` : 'recent highs';

  const outlook =
    direction === 'BULLISH'
      ? `Forecast for ${forecastLabel}: SPY is expected to trade higher (${confidence}% confidence). Upside toward ${resistanceLabel}, invalidated if the session loses ${supportLabel}.`
      : direction === 'BEARISH'
      ? `Forecast for ${forecastLabel}: SPY is expected to trade lower (${confidence}% confidence). Rallies into ${resistanceLabel} are likely to fade, with downside toward ${supportLabel}.`
      : `Forecast for ${forecastLabel}: SPY is expected to stay range-bound (${confidence}% confidence) between ${supportLabel} and ${resistanceLabel}. No directional edge until a break.`;
  const summary = optionsContext?.narrative ? `${outlook} ${optionsContext.narrative}` : outlook;

  reasons.unshift(
    `Call is for ${forecastLabel}, based on the ${formatDisplayDate(latest.date)} close.`
  );

  return {
    date: latest.date,
    forecastDate,
    closePrice: latest.close,
    dailyChangePct,
    direction,
    confidence,
    summary,
    reasons: reasons.slice(0, 7),
    activePatterns,
    nearestSupport,
    nearestResistance,
    isIncremental,
    result: 'pending',
    actualClose: null,
    actualChangePct: null,
  };
}

/** Close-to-close moves inside this band are treated as flat, so only Neutral is correct. */
const NEUTRAL_BAND_PCT = 0.2;

export function gradeForecast(
  direction: DirectionBias,
  basisClose: number,
  actualClose: number
): { result: Exclude<ForecastResult, 'pending'>; actualChangePct: number } {
  const actualChangePct = Number((((actualClose - basisClose) / basisClose) * 100).toFixed(2));

  if (Math.abs(actualChangePct) < NEUTRAL_BAND_PCT) {
    return { result: direction === 'NEUTRAL' ? 'correct' : 'wrong', actualChangePct };
  }
  if (actualChangePct > 0) {
    return { result: direction === 'BULLISH' ? 'correct' : 'wrong', actualChangePct };
  }
  return { result: direction === 'BEARISH' ? 'correct' : 'wrong', actualChangePct };
}

/**
 * Marks each saved forecast correct or wrong once the forecast session's close
 * is in the archive. The open forecast stays pending.
 */
export function scoreAssessments(
  assessments: DailyAssessment[],
  candles: Candle[],
  now: Date = new Date()
): DailyAssessment[] {
  const byDate = new Map(candles.map((candle) => [candle.date, candle]));

  return assessments.map((item) => {
    const forecastDate = item.forecastDate ?? nextTradingDay(item.date);
    const actual = byDate.get(forecastDate);
    if (!actual || !isRegularSessionClosed(forecastDate, now)) {
      return {
        ...item,
        forecastDate,
        result: 'pending',
        actualClose: null,
        actualChangePct: null,
      };
    }

    const graded = gradeForecast(item.direction, item.closePrice, actual.close);
    return {
      ...item,
      forecastDate,
      result: graded.result,
      actualClose: actual.close,
      actualChangePct: graded.actualChangePct,
    };
  });
}

export function summarizeForecasts(assessments: DailyAssessment[]): {
  correct: number;
  wrong: number;
  pending: number;
  accuracy: number | null;
} {
  let correct = 0;
  let wrong = 0;
  for (const item of assessments) {
    if (item.result === 'correct') correct += 1;
    else if (item.result === 'wrong') wrong += 1;
  }
  const graded = correct + wrong;
  return {
    correct,
    wrong,
    pending: assessments.length - graded,
    accuracy: graded === 0 ? null : Math.round((correct / graded) * 100),
  };
}
