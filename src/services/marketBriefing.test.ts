import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  isKeyRelease,
  marketBanner,
  parseFomcCalendar,
  parseRssItems,
  selectWeekReleases,
  upcomingFomc,
} from './marketBriefing';

const FOMC_HTML = `
<a id="1">2026 FOMC Meetings</a>
<div class="row fomc-meeting">
  <div class="fomc-meeting__month"><strong>January</strong></div>
  <div class="fomc-meeting__date">27-28</div>
  <a href="/monetarypolicy/fomcpresconf20260128.htm">Press Conference</a>
</div>
<div class="fomc-meeting">
  <div class="fomc-meeting__month"><strong>March</strong></div>
  <div class="fomc-meeting__date">17-18*</div>
  <a href="/monetarypolicy/fomcpresconf20260318.htm">Press Conference</a>
  <a href="/monetarypolicy/fomcprojtabl20260318.htm">HTML</a>
</div>
<a id="2">2027 FOMC Meetings</a>
<div class="fomc-meeting">
  <div class="fomc-meeting__month"><strong>January</strong></div>
  <div class="fomc-meeting__date">26-27*</div>
  <a href="/monetarypolicy/fomcpresconf20270127.htm">Press Conference</a>
</div>
`;

test('FOMC parser keeps the decision day, SEP asterisk, and press conference', () => {
  const meetings = parseFomcCalendar(FOMC_HTML);
  assert.equal(meetings.length, 3);
  assert.equal(meetings[0].decisionDate, '2026-01-28');
  assert.equal(meetings[0].hasSep, false);
  assert.equal(meetings[0].hasPressConference, true);
  assert.equal(meetings[1].decisionDate, '2026-03-18');
  assert.equal(meetings[1].hasSep, true);
  assert.equal(meetings[2].decisionDate, '2027-01-27');
  assert.deepEqual(
    upcomingFomc(meetings, '2026-02-01').map((meeting) => meeting.decisionDate),
    ['2026-03-18', '2027-01-27']
  );
});

test('week filter keeps key USD releases and flags today', () => {
  const releases = selectWeekReleases(
    [
      {
        title: 'Non-Farm Employment Change',
        country: 'USD',
        date: '2026-12-04T08:30:00-05:00',
        impact: 'High',
        forecast: '92K',
        previous: '165K',
      },
      {
        title: 'Unemployment Claims',
        country: 'USD',
        date: '2026-12-03T08:30:00-05:00',
        impact: 'Low',
        forecast: '192K',
        previous: '189K',
      },
      {
        title: 'FOMC Member Bowman Speaks',
        country: 'USD',
        date: '2026-12-03T10:00:00-05:00',
        impact: 'Low',
      },
      {
        title: 'German CPI',
        country: 'EUR',
        date: '2026-12-03T08:00:00-05:00',
        impact: 'High',
      },
    ],
    '2026-12-03'
  );
  assert.deepEqual(
    releases.map((release) => release.title),
    ['Unemployment Claims', 'Non-Farm Employment Change']
  );
  assert.equal(releases[0].today, true);
  assert.equal(releases[0].timePt.includes('PT'), true);
  assert.equal(releases[1].today, false);
});

test('banners call out an FOMC day and a jobs day', () => {
  const meetings = parseFomcCalendar(FOMC_HTML);
  assert.match(marketBanner(meetings, [], '2026-03-18') ?? '', /FOMC decision day/);
  assert.match(marketBanner(meetings, [], '2026-03-18') ?? '', /SEP/);
  const releases = selectWeekReleases(
    [
      {
        title: 'Non-Farm Employment Change',
        country: 'USD',
        date: '2026-12-04T08:30:00-05:00',
        impact: 'High',
      },
    ],
    '2026-12-04'
  );
  assert.match(marketBanner([], releases, '2026-12-04') ?? '', /Non-Farm Employment Change/);
  assert.equal(marketBanner(meetings, releases, '2026-12-02'), null);
});

test('RSS items decode entities', () => {
  const items = parseRssItems(`
    <item>
      <title><![CDATA[S&amp;P 500 futures rise - CNBC]]></title>
      <link>https://example.com/story</link>
      <pubDate>Fri, 04 Dec 2026 12:00:00 GMT</pubDate>
    </item>
  `);
  assert.equal(items[0].title, 'S&P 500 futures rise - CNBC');
  assert.equal(items[0].link, 'https://example.com/story');
});

test('key release filter skips speeches and keeps claims', () => {
  assert.equal(isKeyRelease('FOMC Member Bowman Speaks', 'Low'), false);
  assert.equal(isKeyRelease('Unemployment Claims', 'Low'), true);
  assert.equal(isKeyRelease('Crude Oil Inventories', 'Low'), false);
  assert.equal(isKeyRelease('Something unexpected', 'High'), true);
});
