import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { buildScenarioCard, ScenarioPath } from '../analysis/scenarios';
import { Candle, DirectionBias, IntradayBar } from '../types/trading';

const RULE: Record<ScenarioPath['id'], string> = {
  bull: '#4ADE80',
  chop: '#F59E0B',
  bear: '#FB7185',
};

export function ScenariosCard({
  daily,
  intraday,
  sessionDate,
  direction,
  confidence,
  releases,
  fomcDecisionDates,
  vixClose,
}: {
  daily: Candle[];
  intraday: IntradayBar[];
  sessionDate: string;
  direction: DirectionBias;
  confidence: number;
  releases?: Array<{ title: string; date: string; timePt: string }>;
  fomcDecisionDates?: string[];
  vixClose?: number | null;
}) {
  const card = useMemo(
    () =>
      buildScenarioCard({
        daily,
        intraday,
        sessionDate,
        direction,
        confidence,
        releases,
        fomcDecisionDates,
        vixClose,
      }),
    [daily, intraday, sessionDate, direction, confidence, releases, fomcDecisionDates, vixClose]
  );
  if (!card) return null;

  return (
    <View style={styles.card}>
      <Text style={styles.title}>Scenarios and triggers</Text>
      <Text style={styles.subtitle}>{card.subtitle}</Text>
      {card.paths.map((path) => (
        <View key={path.id} style={styles.path}>
          <View style={[styles.rule, { backgroundColor: RULE[path.id] }]} />
          <Text style={styles.heading}>
            {path.label}
            <Text style={styles.percent}> · {path.probability}%</Text>
          </Text>
          <Row label="Trigger" value={path.trigger} />
          <Row label="Targets" value={path.targets} />
          {path.note ? <Row label="Note" value={path.note} /> : null}
        </View>
      ))}
    </View>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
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
  },
  subtitle: {
    color: '#94A3B8',
    fontSize: 13,
    lineHeight: 19,
    marginTop: 6,
  },
  path: {
    marginTop: 14,
  },
  rule: {
    height: 3,
    borderRadius: 2,
    marginBottom: 8,
  },
  heading: {
    color: '#F8FAFC',
    fontSize: 16,
    fontWeight: '800',
    marginBottom: 6,
  },
  percent: {
    color: '#F8FAFC',
    fontWeight: '700',
  },
  row: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  label: {
    width: 62,
    color: '#94A3B8',
    fontSize: 13,
    lineHeight: 18,
  },
  value: {
    flex: 1,
    color: '#F8FAFC',
    fontSize: 13,
    lineHeight: 18,
  },
});
