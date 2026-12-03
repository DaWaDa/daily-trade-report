import { Platform } from 'react-native';
import { Candle, DataSourceMode } from '../types/trading';
import { nextTradingDay } from '../utils/dates';

/** Browsers block direct Yahoo Finance requests; route through a read-only CORS proxy on web. */
function marketDataRequestUrl(yahooUrl: string): string {
  if (Platform.OS === 'web') {
    return `https://api.allorigins.win/raw?url=${encodeURIComponent(yahooUrl)}`;
  }
  return yahooUrl;
}

async function fetchMarketJson(yahooUrl: string): Promise<YahooChartResponse> {
  const response = await fetch(marketDataRequestUrl(yahooUrl), {
    headers: {
      Accept: 'application/json',
      ...(Platform.OS === 'web' ? {} : { 'User-Agent': 'Mozilla/5.0' }),
    },
  });

  if (!response.ok) {
    throw new Error(`Market data HTTP ${response.status}`);
  }

  return (await response.json()) as YahooChartResponse;
}

interface YahooChartResponse {
  chart?: {
    result?: Array<{
      timestamp?: number[];
      indicators?: {
        quote?: Array<{
          open?: Array<number | null>;
          high?: Array<number | null>;
          low?: Array<number | null>;
          close?: Array<number | null>;
          volume?: Array<number | null>;
        }>;
      };
    }>;
    error?: { code?: string; description?: string } | null;
  };
}

function toIsoDate(unixSeconds: number): string {
  const d = new Date(unixSeconds * 1000);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseYahooCandles(data: YahooChartResponse): Candle[] {
  const result = data.chart?.result?.[0];
  if (!result || !result.timestamp || !result.indicators?.quote?.[0]) {
    return [];
  }

  const timestamps = result.timestamp;
  const quote = result.indicators.quote[0];
  const opens = quote.open ?? [];
  const highs = quote.high ?? [];
  const lows = quote.low ?? [];
  const closes = quote.close ?? [];
  const volumes = quote.volume ?? [];

  const byDate = new Map<string, Candle>();

  for (let i = 0; i < timestamps.length; i++) {
    const o = opens[i];
    const h = highs[i];
    const l = lows[i];
    const c = closes[i];
    const v = volumes[i] ?? 0;

    if (
      typeof o !== 'number' ||
      typeof h !== 'number' ||
      typeof l !== 'number' ||
      typeof c !== 'number' ||
      Number.isNaN(o) ||
      Number.isNaN(h) ||
      Number.isNaN(l) ||
      Number.isNaN(c)
    ) {
      continue;
    }

    const date = toIsoDate(timestamps[i]);
    byDate.set(date, {
      date,
      open: Number(o.toFixed(2)),
      high: Number(h.toFixed(2)),
      low: Number(l.toFixed(2)),
      close: Number(c.toFixed(2)),
      volume: Math.round(v),
    });
  }

  return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
}

export async function fetchInitialSixMonthSpy(): Promise<{
  candles: Candle[];
  dataSource: DataSourceMode;
}> {
  const url =
    'https://query1.finance.yahoo.com/v8/finance/chart/SPY?range=6mo&interval=1d&includePrePost=false';

  try {
    const json = await fetchMarketJson(url);
    const candles = parseYahooCandles(json);
    if (candles.length >= 30) {
      return { candles, dataSource: 'yahoo' };
    }
    throw new Error('Insufficient SPY candle data returned');
  } catch {
    return {
      candles: generateFallbackSpyCandles(126),
      dataSource: 'simulated',
    };
  }
}

export async function fetchIncrementalSpyCandles(
  lastArchivedDate: string
): Promise<{ candles: Candle[]; dataSource: DataSourceMode }> {
  const lastMs = Date.parse(`${lastArchivedDate}T00:00:00Z`);
  // Start slightly before lastArchivedDate to avoid timezone boundary misses, then filter strictly > lastArchivedDate
  const period1 = Math.floor((lastMs - 86400 * 1000) / 1000);
  const period2 = Math.floor(Date.now() / 1000) + 86400;

  const url = `https://query1.finance.yahoo.com/v8/finance/chart/SPY?period1=${period1}&period2=${period2}&interval=1d&includePrePost=false`;

  try {
    const json = await fetchMarketJson(url);
    const parsed = parseYahooCandles(json).filter((c) => c.date > lastArchivedDate);
    return { candles: parsed, dataSource: 'yahoo' };
  } catch {
    return { candles: [], dataSource: 'simulated' };
  }
}

export function generateNextSimulatedCandle(lastCandle: Candle): Candle {
  const nextDate = nextTradingDay(lastCandle.date);
  const seed = hashString(nextDate);
  const drift = ((seed % 100) - 46) / 100; // slight bullish bias typical of SPY
  const pctMove = drift * 0.018;
  const open = Number((lastCandle.close * (1 + (drift * 0.004))).toFixed(2));
  const close = Number((open * (1 + pctMove)).toFixed(2));
  const range = Math.max(Math.abs(close - open) * 1.4, lastCandle.close * 0.006);
  const high = Number((Math.max(open, close) + range * 0.45).toFixed(2));
  const low = Number((Math.min(open, close) - range * 0.45).toFixed(2));
  const volume = Math.round(55_000_000 + (seed % 35_000_000));

  return { date: nextDate, open, high, low, close, volume };
}

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/**
 * Deterministic 6-month (~126 trading days) SPY-like dataset used as an offline fallback
 * so the app remains fully testable even without network access.
 */
export function generateFallbackSpyCandles(tradingDays = 126): Candle[] {
  const candles: Candle[] = [];
  const end = new Date();
  const dates: string[] = [];

  const cursor = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate()));
  while (dates.length < tradingDays) {
    const day = cursor.getUTCDay();
    if (day !== 0 && day !== 6) {
      dates.push(toIsoDate(Math.floor(cursor.getTime() / 1000)));
    }
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  dates.reverse();

  let price = 562.0;

  for (let i = 0; i < dates.length; i++) {
    // Combine multi-wave structure so realistic double tops, double bottoms, flags, and key levels form
    const wave1 = Math.sin(i * 0.22) * 2.4;
    const wave2 = Math.cos(i * 0.09) * 1.6;
    const trend = 0.28;
    const noise = ((hashString(dates[i]) % 100) - 50) * 0.035;

    const open = Number(price.toFixed(2));
    const close = Number(Math.max(480, open + wave1 * 0.45 + wave2 * 0.3 + trend + noise).toFixed(2));
    const spread = Math.max(Math.abs(close - open) * 1.35, open * 0.0065);
    const high = Number((Math.max(open, close) + spread * 0.5).toFixed(2));
    const low = Number((Math.min(open, close) - spread * 0.5).toFixed(2));
    const volume = Math.round(58_000_000 + (hashString(dates[i]) % 32_000_000));

    candles.push({
      date: dates[i],
      open,
      high,
      low,
      close,
      volume,
    });

    price = close;
  }

  return candles;
}
