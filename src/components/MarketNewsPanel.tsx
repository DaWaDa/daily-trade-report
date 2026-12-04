import React from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { formatDisplayDate, formatPacificStamp } from '../utils/dates';
import { FomcMeeting, MarketBriefing } from '../services/marketBriefing';

export function MarketNewsPanel({ briefing }: { briefing: MarketBriefing | null | undefined }) {
  if (!briefing) {
    return (
      <View style={styles.card}>
        <Text style={styles.title}>Market news</Text>
        <Text style={styles.note}>This snapshot does not include the news briefing yet.</Text>
      </View>
    );
  }

  const next = briefing.fomc[0];

  return (
    <View style={styles.wrap}>
      <Text style={styles.updated}>Updated {formatPacificStamp(briefing.updatedAt)}</Text>

      <View style={styles.card}>
        <Text style={styles.title}>Upcoming Fed</Text>
        {next ? (
          <View style={styles.next}>
            <Text style={styles.kicker}>NEXT FOMC</Text>
            <Text style={styles.nextDate}>{next.label}</Text>
            <Text style={styles.nextMeta}>
              Decision {formatDisplayDate(next.decisionDate)} · {meetingFlags(next)} · {next.timePt}
            </Text>
          </View>
        ) : (
          <Text style={styles.note}>No upcoming FOMC date was found.</Text>
        )}
        {briefing.fomc.slice(1).map((meeting) => (
          <View key={meeting.decisionDate} style={styles.row}>
            <View style={styles.rowBody}>
              <Text style={styles.rowTitle}>{meeting.label}</Text>
              <Text style={styles.rowMeta}>{meetingFlags(meeting)} · {meeting.timePt}</Text>
            </View>
          </View>
        ))}
        <Text style={styles.section}>Speeches</Text>
        {briefing.speeches.length === 0 ? (
          <Text style={styles.note}>No speeches on this week's calendar.</Text>
        ) : (
          briefing.speeches.map((speech) => (
            <Pressable key={`${speech.date}-${speech.title}`} onPress={() => open(speech.link)} style={styles.row}>
              <View style={styles.rowBody}>
                <Text style={styles.rowTitle}>
                  {speech.speaker}
                  {speech.scheduled ? '' : ' · recent'}
                </Text>
                <Text style={styles.rowMeta} numberOfLines={2}>
                  {speech.title}
                </Text>
                <Text style={styles.rowTime}>
                  {speech.date} · {speech.timePt || 'time posted'}
                </Text>
              </View>
            </Pressable>
          ))
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.title}>This week's releases</Text>
        <Text style={styles.note}>Times are Pacific. CPI, jobs, inflation, GDP, and claims are included.</Text>
        {briefing.releases.length === 0 ? (
          <Text style={styles.note}>No key U.S. releases on this week's calendar.</Text>
        ) : (
          briefing.releases.map((release) => (
            <View key={`${release.date}-${release.title}`} style={[styles.row, release.today && styles.today]}>
              <View style={styles.rowBody}>
                <Text style={styles.rowTitle}>
                  {release.today ? 'Today · ' : ''}
                  {release.title}
                </Text>
                <Text style={styles.rowMeta}>
                  {release.date} · {release.timePt} · {release.impact}
                  {release.forecast ? ` · fc ${release.forecast}` : ''}
                  {release.previous ? ` · prev ${release.previous}` : ''}
                </Text>
              </View>
            </View>
          ))
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.title}>Market headlines</Text>
        {briefing.headlines.length === 0 ? (
          <Text style={styles.note}>Headlines were not available.</Text>
        ) : (
          briefing.headlines.map((item) => (
            <Pressable key={item.link} onPress={() => open(item.link)} style={styles.row}>
              <View style={styles.rowBody}>
                <Text style={styles.rowTitle}>{item.title}</Text>
                <Text style={styles.rowMeta}>
                  {item.source}
                  {item.timePt ? ` · ${item.timePt}` : ''}
                </Text>
              </View>
            </Pressable>
          ))
        )}
        <Text style={styles.sources}>{briefing.sources.join(' · ')}</Text>
      </View>
    </View>
  );
}

function meetingFlags(meeting: FomcMeeting): string {
  return [meeting.hasSep ? 'SEP' : 'No SEP', meeting.hasPressConference ? 'press conference' : 'no press conference'].join(' · ');
}

function open(url: string) {
  if (!url) return;
  void Linking.openURL(url);
}

const styles = StyleSheet.create({
  wrap: {
    gap: 12,
  },
  updated: {
    color: '#64748B',
    fontSize: 11,
    fontWeight: '600',
  },
  card: {
    backgroundColor: '#111827',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#1F2937',
  },
  title: {
    color: '#F8FAFC',
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 8,
  },
  section: {
    color: '#CBD5E1',
    fontSize: 13,
    fontWeight: '700',
    marginTop: 12,
  },
  next: {
    backgroundColor: '#172554',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#1D4ED8',
  },
  kicker: {
    color: '#93C5FD',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  nextDate: {
    color: '#F8FAFC',
    fontSize: 16,
    fontWeight: '800',
    marginTop: 4,
  },
  nextMeta: {
    color: '#BFDBFE',
    fontSize: 12,
    marginTop: 4,
  },
  note: {
    color: '#94A3B8',
    fontSize: 12,
    lineHeight: 18,
  },
  row: {
    borderTopWidth: 1,
    borderTopColor: '#1F2937',
    paddingTop: 10,
    marginTop: 10,
  },
  today: {
    backgroundColor: 'rgba(245, 158, 11, 0.08)',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingBottom: 8,
  },
  rowBody: {
    gap: 2,
  },
  rowTitle: {
    color: '#F8FAFC',
    fontSize: 14,
    fontWeight: '700',
  },
  rowMeta: {
    color: '#94A3B8',
    fontSize: 12,
    lineHeight: 17,
  },
  rowTime: {
    color: '#64748B',
    fontSize: 11,
    marginTop: 2,
  },
  sources: {
    color: '#475569',
    fontSize: 10,
    marginTop: 12,
    lineHeight: 15,
  },
});
