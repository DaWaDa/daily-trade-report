import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Line } from 'react-native-svg';
import { buildLevelsMap, layoutMapLevels, MapRole } from '../analysis/levelsMap';
import { Candle, IntradayBar } from '../types/trading';

const ROLE_COLOR: Record<MapRole, string> = {
  resistance: '#FB7185',
  support: '#4ADE80',
  open: '#F59E0B',
  pivot: '#94A3B8',
};

export function LevelsMap({
  daily,
  intraday,
  sessionDate,
  vixClose,
}: {
  daily: Candle[];
  intraday: IntradayBar[];
  sessionDate: string;
  vixClose?: number | null;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const levels = useMemo(
    () => buildLevelsMap({ daily, intraday, sessionDate, vixClose }),
    [daily, intraday, sessionDate, vixClose]
  );
  const height = Math.max(280, levels.length * 38 + 24);
  const placed = useMemo(() => layoutMapLevels(levels, height, 36), [levels, height]);

  if (placed.length === 0) return null;

  return (
    <View style={styles.card}>
      <Text style={styles.title}>Levels map</Text>
      <Text style={styles.subtitle}>
        Prior-day marks, the 10-day range and price zones that stopped SPY at least twice in the last ~3 months.
      </Text>
      <View style={[styles.plot, { height }]}>
        <Svg width="100%" height={height} style={StyleSheet.absoluteFill}>
          {placed.map((level) => (
            <React.Fragment key={level.id}>
              <Line
                x1={8}
                y1={level.lineY}
                x2={58}
                y2={level.lineY}
                stroke={ROLE_COLOR[level.role]}
                strokeWidth={level.role === 'open' ? 2.5 : 2}
                strokeDasharray={level.dashed ? '3 3' : undefined}
              />
              {Math.abs(level.labelY - level.lineY) > 6 ? (
                <Line
                  x1={58}
                  y1={level.lineY}
                  x2={74}
                  y2={level.labelY}
                  stroke="#334155"
                  strokeWidth={1}
                />
              ) : null}
            </React.Fragment>
          ))}
        </Svg>
        {placed.map((level) => {
          const expanded = openId === level.id;
          return (
            <Pressable
              key={level.id}
              style={[styles.label, { top: level.labelY - 16 }]}
              onPress={() => setOpenId(expanded ? null : level.id)}
              onPointerEnter={() => setOpenId(level.id)}
              onPointerLeave={() => setOpenId((current) => (current === level.id ? null : current))}
            >
              <Text numberOfLines={expanded ? undefined : 1} style={styles.labelLine}>
                <Text style={[styles.price, { color: ROLE_COLOR[level.role] }]}>{level.price.toFixed(2)} </Text>
                <Text style={styles.name}>{level.name}</Text>
              </Text>
              <Text numberOfLines={expanded ? undefined : 1} style={styles.detail}>
                {level.detail}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.legend}>
        <LegendSwatch color={ROLE_COLOR.resistance} label="Resistance" />
        <LegendSwatch color={ROLE_COLOR.support} label="Support" />
        <LegendSwatch color={ROLE_COLOR.open} label="Expected open" />
        <LegendSwatch color={ROLE_COLOR.pivot} label="Pivot" dashed />
      </View>
    </View>
  );
}

function LegendSwatch({ color, label, dashed }: { color: string; label: string; dashed?: boolean }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.swatch, { backgroundColor: dashed ? 'transparent' : color, borderColor: color, borderStyle: dashed ? 'dashed' : 'solid' }]} />
      <Text style={styles.legendText}>{label}</Text>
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
    fontSize: 12,
    lineHeight: 18,
    marginTop: 4,
  },
  plot: {
    marginTop: 12,
    position: 'relative',
  },
  label: {
    position: 'absolute',
    left: 76,
    right: 0,
  },
  labelLine: {
    fontSize: 13,
    lineHeight: 16,
  },
  price: {
    fontSize: 13,
    fontWeight: '800',
  },
  name: {
    color: '#F8FAFC',
    fontSize: 13,
    fontWeight: '700',
  },
  detail: {
    color: '#94A3B8',
    fontSize: 11,
    lineHeight: 15,
    marginTop: 1,
  },
  legend: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginTop: 8,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  swatch: {
    width: 14,
    height: 3,
    borderRadius: 1,
    borderWidth: 1,
  },
  legendText: {
    color: '#CBD5E1',
    fontSize: 11,
    fontWeight: '600',
  },
});
