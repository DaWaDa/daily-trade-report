import { addDays, pacificDateIso } from '../utils/dates';

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

const FOMC_URL = 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm';
const SPEECH_URL = 'https://www.federalreserve.gov/feeds/speeches.xml';
const CALENDAR_URL = 'https://nfs.faireconomy.media/ff_calendar_thisweek.json';
const GOOGLE_NEWS_URL =
  'https://news.google.com/rss/search?q=S%26P+500+OR+%22Federal+Reserve%22+OR+SPY+stock&hl=en-US&gl=US&ceid=US:en';
const YAHOO_NEWS_URL = 'https://feeds.finance.yahoo.com/rss/2.0/headline?s=SPY&region=US&lang=en-US';

const MONTHS: Record<string, number> = {
  January: 1,
  February: 2,
  March: 3,
  April: 4,
  May: 5,
  June: 6,
  July: 7,
  August: 8,
  September: 9,
  October: 10,
  November: 11,
  December: 12,
};

export interface FomcMeeting {
  startDate: string;
  decisionDate: string;
  label: string;
  hasSep: boolean;
  hasPressConference: boolean;
  timePt: string;
  url: string;
}

export interface FedSpeech {
  speaker: string;
  title: string;
  date: string;
  timePt: string;
  scheduled: boolean;
  link: string;
}

export interface EconRelease {
  title: string;
  date: string;
  timePt: string;
  impact: string;
  forecast: string;
  previous: string;
  today: boolean;
}

export interface NewsHeadline {
  title: string;
  source: string;
  publishedAt: string;
  timePt: string;
  link: string;
}

export interface MarketBriefing {
  updatedAt: string;
  fomc: FomcMeeting[];
  nextFomcDate: string | null;
  speeches: FedSpeech[];
  releases: EconRelease[];
  headlines: NewsHeadline[];
  banner: string | null;
  sources: string[];
}

interface CalendarEvent {
  title: string;
  country: string;
  date: string;
  impact: string;
  forecast?: string;
  previous?: string;
}

const RELEASE_PATTERNS = [
  /CPI/i,
  /PPI/i,
  /\bPCE\b/i,
  /\bGDP\b/i,
  /Non-Farm/i,
  /Nonfarm/i,
  /Unemployment Rate/i,
  /Jobless Claims/i,
  /Unemployment Claims/i,
  /Retail Sales/i,
  /\bISM\b/i,
  /\bADP\b/i,
  /Average Hourly Earnings/i,
  /Durable Goods/i,
  /Housing Starts/i,
  /Consumer Confidence/i,
  /Michigan/i,
  /\bJOLTS\b/i,
];

export function parseFomcCalendar(html: string): FomcMeeting[] {
  const meetings: FomcMeeting[] = [];
  const parts = html.split(/<a id="\d+">(\d{4}) FOMC Meetings<\/a>/);
  for (let i = 1; i < parts.length; i += 2) {
    const year = Number(parts[i]);
    const block = parts[i + 1] ?? '';
    const row =
      /<strong>(January|February|March|April|May|June|July|August|September|October|November|December)<\/strong>[\s\S]{0,700}?fomc-meeting__date[^>]*>([^<]+)</g;
    let match: RegExpExecArray | null;
    while ((match = row.exec(block))) {
      const month = MONTHS[match[1]];
      const raw = match[2].trim();
      const days = raw
        .replace('*', '')
        .split('-')
        .map((part) => Number(part.trim()))
        .filter((day) => day > 0);
      if (!month || days.length === 0) continue;
      const startDay = days[0];
      const decisionDay = days[days.length - 1];
      const nextMonth = block.slice(match.index + 40).search(/<strong>(?:January|February|March|April|May|June|July|August|September|October|November|December)<\/strong>/);
      const sliceEnd = nextMonth === -1 ? match.index + 1200 : match.index + 40 + nextMonth;
      const slice = block.slice(match.index, sliceEnd);
      const hasSep = raw.includes('*') || /fomcprojtabl/i.test(slice);
      const linkedPressConference = /fomcpresconf|Press Conference/i.test(slice);
      // The Board has held a chair press conference after every scheduled meeting since 2019.
      // Future dates often omit the link until materials are posted.
      const hasPressConference = linkedPressConference || year >= 2019;
      const decisionDate = isoDate(year, month, decisionDay);
      meetings.push({
        startDate: isoDate(year, month, startDay),
        decisionDate,
        label: days.length === 1 ? `${match[1]} ${decisionDay}` : `${match[1]} ${startDay}–${decisionDay}`,
        hasSep,
        hasPressConference,
        timePt: '11:00 AM PT',
        url: 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm',
      });
    }
  }
  return meetings.sort((a, b) => a.decisionDate.localeCompare(b.decisionDate));
}

export function upcomingFomc(meetings: FomcMeeting[], today: string, limit = 6): FomcMeeting[] {
  return meetings.filter((meeting) => meeting.decisionDate >= today).slice(0, limit);
}

export function parseRssItems(xml: string): Array<{ title: string; link: string; pubDate: string }> {
  return xml
    .split(/<item\b/i)
    .slice(1)
    .map((chunk) => ({
      title: decodeXml(tagValue(chunk, 'title')),
      link: decodeXml(tagValue(chunk, 'link')).trim(),
      pubDate: decodeXml(tagValue(chunk, 'pubDate')).trim(),
    }))
    .filter((item) => item.title && item.link);
}

export function isKeyRelease(title: string, impact: string): boolean {
  if (/speak/i.test(title)) return false;
  if (impact === 'High') return true;
  return RELEASE_PATTERNS.some((pattern) => pattern.test(title));
}

export function selectWeekReleases(events: CalendarEvent[], today: string): EconRelease[] {
  const start = mondayOf(today);
  const end = addDays(start, 6);
  return events
    .filter((event) => event.country === 'USD' && isKeyRelease(event.title, event.impact))
    .map((event) => {
      const clock = pacificClock(event.date);
      return {
        title: event.title,
        date: clock.date,
        timePt: clock.time,
        impact: event.impact,
        forecast: event.forecast ?? '',
        previous: event.previous ?? '',
        today: clock.date === today,
      };
    })
    .filter((event) => event.date >= start && event.date <= end)
    .sort((a, b) => a.date.localeCompare(b.date) || a.timePt.localeCompare(b.timePt));
}

export function selectSpeeches(events: CalendarEvent[], rssXml: string, today: string): FedSpeech[] {
  const scheduled = events
    .filter((event) => event.country === 'USD' && /speak/i.test(event.title))
    .map((event) => {
      const clock = pacificClock(event.date);
      return {
        speaker: speakerFromTitle(event.title),
        title: event.title,
        date: clock.date,
        timePt: clock.time,
        scheduled: true,
        link: 'https://www.federalreserve.gov/newsevents/speech.htm',
      };
    })
    .filter((speech) => speech.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date));

  const recent = parseRssItems(rssXml)
    .slice(0, 6)
    .map((item) => {
      const clock = item.pubDate ? pacificClock(item.pubDate) : { date: today, time: '' };
      const speaker = item.title.split(',')[0]?.trim() || 'Fed official';
      return {
        speaker,
        title: item.title.includes(',') ? item.title.slice(item.title.indexOf(',') + 1).trim() : item.title,
        date: clock.date,
        timePt: clock.time,
        scheduled: false,
        link: item.link,
      };
    });

  return [...scheduled, ...recent].slice(0, 8);
}

export function selectHeadlines(
  googleXml: string,
  yahooXml: string
): NewsHeadline[] {
  const combined = [
    ...parseRssItems(googleXml).map((item) => toHeadline(item, 'Google News')),
    ...parseRssItems(yahooXml).map((item) => toHeadline(item, 'Yahoo Finance')),
  ].filter((item) => item.title && item.link);
  const seen = new Set<string>();
  const unique: NewsHeadline[] = [];
  for (const item of combined.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))) {
    const key = item.title.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 48);
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(item);
    if (unique.length >= 10) break;
  }
  return unique;
}

export function marketBanner(
  fomc: FomcMeeting[],
  releases: EconRelease[],
  today: string
): string | null {
  const meeting = fomc.find((item) => item.decisionDate === today);
  if (meeting) {
    const extras = [
      meeting.hasSep ? 'SEP projections' : '',
      meeting.hasPressConference ? 'press conference 11:00 AM PT' : 'statement 11:00 AM PT',
    ].filter(Boolean);
    return `FOMC decision day · ${extras.join(' · ')}`;
  }
  const todays = releases.filter((release) => release.date === today);
  const major = todays.filter((release) =>
    /CPI|PPI|PCE|GDP|Non-Farm|Nonfarm|Unemployment Rate|Jobless|Claims/i.test(release.title)
  );
  const shown = (major.length > 0 ? major : todays).slice(0, 3);
  if (shown.length === 0) return null;
  return `Today · ${shown.map((release) => `${release.title} ${release.timePt}`).join(' · ')}`;
}

export function pacificClock(input: string): { date: string; time: string } {
  const date = new Date(input);
  if (Number.isNaN(date.getTime())) return { date: '', time: '' };
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: 'numeric',
    minute: '2-digit',
    hourCycle: 'h12',
  }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  let hour = Number(get('hour'));
  if (hour === 24) hour = 0;
  const dayPeriod = get('dayPeriod') || (hour >= 12 ? 'PM' : 'AM');
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    time: `${hour}:${get('minute')} ${dayPeriod} PT`,
  };
}

export async function fetchMarketBriefing(now = new Date()): Promise<MarketBriefing> {
  const today = pacificDateIso(now);
  const [fomcHtml, speechesXml, calendarText, googleXml, yahooXml] = await Promise.all([
    fetchText(FOMC_URL),
    fetchText(SPEECH_URL),
    fetchText(CALENDAR_URL),
    fetchText(GOOGLE_NEWS_URL),
    fetchText(YAHOO_NEWS_URL),
  ]);
  const meetings = fomcHtml ? upcomingFomc(parseFomcCalendar(fomcHtml), today) : [];
  const events = parseCalendar(calendarText);
  const releases = selectWeekReleases(events, today);
  const speeches = selectSpeeches(events, speechesXml, today);
  const headlines = selectHeadlines(googleXml, yahooXml);
  return {
    updatedAt: now.toISOString(),
    fomc: meetings,
    nextFomcDate: meetings[0]?.decisionDate ?? null,
    speeches,
    releases,
    headlines,
    banner: marketBanner(meetings, releases, today),
    sources: [
      'federalreserve.gov FOMC calendar',
      'federalreserve.gov speeches RSS',
      'Faireconomy weekly calendar',
      'Google News and Yahoo Finance RSS',
    ],
  };
}

async function fetchText(url: string): Promise<string> {
  try {
    const response = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,application/xml,application/json,text/xml,*/*' },
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) return '';
    return await response.text();
  } catch {
    return '';
  }
}

function parseCalendar(text: string): CalendarEvent[] {
  if (!text.trim().startsWith('[')) return [];
  try {
    const parsed = JSON.parse(text) as CalendarEvent[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function toHeadline(item: { title: string; link: string; pubDate: string }, fallbackSource: string): NewsHeadline {
  let title = item.title;
  let source = fallbackSource;
  const split = title.lastIndexOf(' - ');
  if (split > 20) {
    source = title.slice(split + 3).trim();
    title = title.slice(0, split).trim();
  }
  const publishedAt = item.pubDate ? new Date(item.pubDate).toISOString() : '';
  const clock = publishedAt ? pacificClock(publishedAt) : { date: '', time: '' };
  return {
    title,
    source,
    publishedAt,
    timePt: clock.date ? `${clock.date} ${clock.time}` : '',
    link: item.link,
  };
}

function speakerFromTitle(title: string): string {
  const named = title.match(/(?:Chair|Member|Governor|President)\s+([A-Za-z.'-]+)/i);
  if (named) return named[1];
  return title.replace(/\s+speaks$/i, '').trim();
}

function mondayOf(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  const delta = weekday === 0 ? -6 : 1 - weekday;
  return addDays(iso, delta);
}

function isoDate(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function tagValue(chunk: string, tag: string): string {
  const match = chunk.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i'));
  return match?.[1] ?? '';
}

function decodeXml(value: string): string {
  const text = value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  return text
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
    .replace(/&amp;/g, '&')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}
