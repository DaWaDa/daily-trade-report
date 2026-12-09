import { Candle, DataSourceMode, IntradayBar } from '../types/trading';
import { etMinutes, sessionDateEt, zonedParts, NEW_YORK_ZONE } from '../utils/dates';
import type { OptionChainInput } from '../analysis/greeks';
import { fetchMarketBriefing, type MarketBriefing } from './marketBriefing';
import { fetchSpyOptionChain } from './yahooOptions';

const CHART_URL = 'https://query1.finance.yahoo.com/v8/finance/chart/SPY';

export function symbolChartUrl(symbol: string, interval: string, range: string): string {
  const params = new URLSearchParams({ range, interval, includePrePost: 'false' });
  return `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?${params.toString()}`;
}

export interface MarketBundle {
  daily: Candle[];
  hourly: IntradayBar[];
  intraday5m: IntradayBar[];
  dataSource: DataSourceMode;
  optionChain?: OptionChainInput | null;
  marketBriefing?: MarketBriefing | null;
  /** Latest daily ^VIX close. Null when Yahoo does not return it. */
  vixClose?: number | null;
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
    error?: { description?: string } | null;
  };
}

export function chartUrl(interval: string, range: string, includePrePost: boolean): string {
  const params = new URLSearchParams({
    range,
    interval,
    includePrePost: includePrePost ? 'true' : 'false',
  });
  return `${CHART_URL}?${params.toString()}`;
}

export async function fetchYahooChart(url: string): Promise<YahooChartResponse> {
  const response = await fetch(url, {
    headers: {
      Accept: 'application/json',
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
    },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) {
    throw new Error(`Yahoo chart HTTP ${response.status}`);
  }
  const json = (await response.json()) as YahooChartResponse;
  if (json.chart?.error) {
    throw new Error(json.chart.error.description || 'Yahoo chart error');
  }
  return json;
}

function quoteRows(data: YahooChartResponse): Array<{
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}> {
  const result = data.chart?.result?.[0];
  const timestamps = result?.timestamp;
  const quote = result?.indicators?.quote?.[0];
  if (!timestamps || !quote) return [];

  const rows = [];
  for (let i = 0; i < timestamps.length; i += 1) {
    const open = quote.open?.[i];
    const high = quote.high?.[i];
    const low = quote.low?.[i];
    const close = quote.close?.[i];
    if (
      typeof open !== 'number' ||
      typeof high !== 'number' ||
      typeof low !== 'number' ||
      typeof close !== 'number' ||
      !Number.isFinite(open) ||
      !Number.isFinite(high) ||
      !Number.isFinite(low) ||
      !Number.isFinite(close)
    ) {
      continue;
    }
    rows.push({
      time: timestamps[i] * 1000,
      open: Number(open.toFixed(2)),
      high: Number(high.toFixed(2)),
      low: Number(low.toFixed(2)),
      close: Number(close.toFixed(2)),
      volume: Math.round(quote.volume?.[i] ?? 0),
    });
  }
  return rows;
}

function isClockBar(time: number, intervalMinutes: number): boolean {
  const parts = zonedParts(new Date(time), NEW_YORK_ZONE);
  if (parts.second !== 0) return false;
  const minutes = parts.hour * 60 + parts.minute;
  if (intervalMinutes === 5) return minutes % 5 === 0;
  if (intervalMinutes >= 60) return parts.minute === 0 || parts.minute === 30;
  return minutes % intervalMinutes === 0;
}

export function parseDailyCandles(data: YahooChartResponse): Candle[] {
  const byDate = new Map<string, Candle>();
  for (const row of quoteRows(data)) {
    const date = sessionDateEt(row.time);
    byDate.set(date, {
      date,
      open: row.open,
      high: row.high,
      low: row.low,
      close: row.close,
      volume: row.volume,
    });
  }
  return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
}

export function parseIntradayBars(data: YahooChartResponse, intervalMinutes: number): IntradayBar[] {
  const byTime = new Map<number, IntradayBar>();
  for (const row of quoteRows(data)) {
    if (!isClockBar(row.time, intervalMinutes)) continue;
    const minutes = etMinutes(row.time);
    if (minutes < 4 * 60 || minutes >= 20 * 60) continue;
    byTime.set(row.time, {
      time: row.time,
      date: sessionDateEt(row.time),
      open: row.open,
      high: row.high,
      low: row.low,
      close: row.close,
      volume: row.volume,
    });
  }
  return Array.from(byTime.values()).sort((a, b) => a.time - b.time);
}

export async function fetchSpyBundle(): Promise<MarketBundle> {
  const [dailyRaw, hourlyRaw, fiveRaw] = await Promise.all([
    fetchYahooChart(chartUrl('1d', '6mo', false)),
    fetchYahooChart(chartUrl('60m', '1mo', true)),
    fetchYahooChart(chartUrl('5m', '5d', true)),
  ]);
  const daily = parseDailyCandles(dailyRaw);
  if (daily.length < 30) {
    throw new Error('Insufficient SPY daily candles');
  }
  let optionChain: OptionChainInput | null = null;
  let marketBriefing: MarketBriefing | null = null;
  let vixClose: number | null = null;
  const [optionsResult, briefingResult, vixResult] = await Promise.allSettled([
    fetchSpyOptionChain(),
    fetchMarketBriefing(),
    fetchYahooChart(symbolChartUrl('^VIX', '1d', '10d')),
  ]);
  if (optionsResult.status === 'fulfilled') optionChain = optionsResult.value;
  if (briefingResult.status === 'fulfilled') marketBriefing = briefingResult.value;
  if (vixResult.status === 'fulfilled') {
    const vixCandles = parseDailyCandles(vixResult.value);
    const last = vixCandles[vixCandles.length - 1];
    vixClose = last && last.close > 0 ? last.close : null;
  }
  return {
    daily,
    hourly: parseIntradayBars(hourlyRaw, 60),
    intraday5m: parseIntradayBars(fiveRaw, 5),
    dataSource: 'yahoo',
    optionChain,
    marketBriefing,
    vixClose,
  };
}
