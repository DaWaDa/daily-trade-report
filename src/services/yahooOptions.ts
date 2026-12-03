import { OptionChainInput, OptionContract } from '../analysis/greeks';
import { instantAtZone, isoDate, NEW_YORK_ZONE, sessionDateEt } from '../utils/dates';

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

interface YahooOptionQuote {
  strike?: number;
  impliedVolatility?: number;
  openInterest?: number;
  expiration?: number;
}

interface YahooOptionsResult {
  expirationDates?: number[];
  quote?: {
    regularMarketPrice?: number;
    trailingAnnualDividendYield?: number;
  };
  options?: Array<{
    expirationDate?: number;
    calls?: YahooOptionQuote[];
    puts?: YahooOptionQuote[];
  }>;
}

function cookieHeader(response: Response, previous = ''): string {
  const fresh = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : [];
  const parts = previous ? previous.split('; ').filter(Boolean) : [];
  for (const cookie of fresh) {
    const pair = cookie.split(';')[0]?.trim();
    if (pair) parts.push(pair);
  }
  return parts.join('; ');
}

async function yahooSession(): Promise<{ cookie: string; crumb: string }> {
  const seed = await fetch('https://fc.yahoo.com', {
    headers: { 'User-Agent': USER_AGENT },
    redirect: 'manual',
    signal: AbortSignal.timeout(15000),
  });
  let cookie = cookieHeader(seed);
  const crumbResponse = await fetch('https://query1.finance.yahoo.com/v1/test/getcrumb', {
    headers: { 'User-Agent': USER_AGENT, Cookie: cookie, Accept: 'text/plain' },
    signal: AbortSignal.timeout(15000),
  });
  cookie = cookieHeader(crumbResponse, cookie);
  const crumb = (await crumbResponse.text()).trim();
  if (!crumbResponse.ok || crumb.length < 4 || crumb.includes('<') || crumb.includes(' ')) {
    throw new Error('Yahoo options crumb was not issued');
  }
  return { cookie, crumb };
}

async function fetchChain(session: { cookie: string; crumb: string }, date?: number): Promise<YahooOptionsResult> {
  const params = new URLSearchParams({ crumb: session.crumb });
  if (date !== undefined) params.set('date', String(date));
  const response = await fetch(`https://query1.finance.yahoo.com/v7/finance/options/SPY?${params}`, {
    headers: { 'User-Agent': USER_AGENT, Cookie: session.cookie, Accept: 'application/json' },
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(`Yahoo options HTTP ${response.status}`);
  const json = (await response.json()) as { optionChain?: { result?: YahooOptionsResult[] } };
  const result = json.optionChain?.result?.[0];
  if (!result) throw new Error('Yahoo options chain was empty');
  return result;
}

async function riskFreeRate(): Promise<number> {
  try {
    const response = await fetch('https://query1.finance.yahoo.com/v8/finance/chart/%5EIRX?range=5d&interval=1d', {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) return 0.04;
    const json = (await response.json()) as {
      chart?: { result?: Array<{ meta?: { regularMarketPrice?: number } }> };
    };
    const price = json.chart?.result?.[0]?.meta?.regularMarketPrice;
    if (typeof price === 'number' && price > 0 && price < 20) return price / 100;
  } catch {
    // A missing bill yield falls back to 4%.
  }
  return 0.04;
}

function expirationIso(unixSeconds: number): string {
  const date = new Date(unixSeconds * 1000);
  return isoDate(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

function expirationCloseMs(iso: string): number {
  const [year, month, day] = iso.split('-').map(Number);
  return instantAtZone(NEW_YORK_ZONE, year, month, day, 16, 0).getTime();
}

function calendarDte(todayEt: string, expiration: string): number {
  const [y1, m1, d1] = todayEt.split('-').map(Number);
  const [y2, m2, d2] = expiration.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

function contractsFrom(result: YahooOptionsResult, spot: number): OptionContract[] {
  const chain = result.options?.[0];
  if (!chain?.expirationDate) return [];
  const expiration = expirationIso(chain.expirationDate);
  const expirationMs = expirationCloseMs(expiration);
  const rows: OptionContract[] = [];
  const take = (quotes: YahooOptionQuote[] | undefined, type: 'call' | 'put') => {
    for (const quote of quotes ?? []) {
      const strike = quote.strike;
      const iv = quote.impliedVolatility;
      const openInterest = quote.openInterest ?? 0;
      if (typeof strike !== 'number' || typeof iv !== 'number') continue;
      if (!(openInterest > 0) || !(iv > 0.01) || iv > 3) continue;
      if (Math.abs(strike - spot) / spot > 0.25) continue;
      rows.push({ expiration, expirationMs, strike, type, iv, openInterest });
    }
  };
  take(chain.calls, 'call');
  take(chain.puts, 'put');
  return rows;
}

/** Yahoo options chain for expirations through 30 calendar days. No API key. */
export async function fetchSpyOptionChain(now = new Date()): Promise<OptionChainInput> {
  const session = await yahooSession();
  const [first, rate] = await Promise.all([fetchChain(session), riskFreeRate()]);
  const spot = first.quote?.regularMarketPrice;
  if (!(typeof spot === 'number') || !(spot > 0)) throw new Error('Yahoo options quote had no spot');
  const dividendYield = first.quote?.trailingAnnualDividendYield;
  const yieldDecimal = typeof dividendYield === 'number' && dividendYield >= 0 && dividendYield < 0.2 ? dividendYield : 0.012;
  const todayEt = sessionDateEt(now.getTime());
  const expirations = (first.expirationDates ?? []).filter((stamp) => {
    const dte = calendarDte(todayEt, expirationIso(stamp));
    return dte >= 0 && dte <= 30;
  });
  const contracts = contractsFrom(first, spot);
  for (const stamp of expirations) {
    if (stamp === first.options?.[0]?.expirationDate) continue;
    try {
      const page = await fetchChain(session, stamp);
      contracts.push(...contractsFrom(page, spot));
    } catch {
      // One missing expiration still leaves the rest of the book.
    }
  }
  if (contracts.length === 0) throw new Error('Yahoo options chain had no usable contracts');
  return { contracts, rate, dividendYield: yieldDecimal, fetchedAt: now.toISOString(), spot };
}
