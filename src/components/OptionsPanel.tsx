import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { formatExposure, OptionsPositioning } from '../analysis/greeks';
import { ExposureChart } from './ExposureChart';

interface OptionsPanelProps {
  positioning: OptionsPositioning | null | undefined;
}

function money(value: number | null): string {
  return value === null ? '—' : `$${value.toFixed(2)}`;
}

export const OptionsPanel: React.FC<OptionsPanelProps> = ({ positioning }) => {
  const [scope, setScope] = useState<'nearest' | 'aggregate'>('aggregate');
  if (!positioning) {
    return (
      <View style={styles.card}>
        <Text style={styles.title}>Options positioning</Text>
        <Text style={styles.note}>The options chain was not available for this snapshot.</Text>
      </View>
    );
  }
  const book = scope === 'nearest' ? positioning.nearest : positioning.aggregate;
  const regimeColor = positioning.regime === 'positive' ? '#4ADE80' : positioning.regime === 'negative' ? '#F87171' : '#FBBF24';

  return (
    <View style={styles.stack}>
      <View style={styles.card}>
        <View style={styles.header}>
          <View style={styles.titleBlock}>
            <Text style={styles.title}>Dealer gamma and delta</Text>
            <Text style={[styles.regime, { color: regimeColor }]}>
              {positioning.regime === 'positive' ? 'POSITIVE GAMMA' : positioning.regime === 'negative' ? 'NEGATIVE GAMMA' : 'FLAT GAMMA'}
            </Text>
          </View>
          <View style={styles.toggle}>
            {(['nearest', 'aggregate'] as const).map((key) => {
              const active = scope === key;
              return (
                <Pressable key={key} onPress={() => setScope(key)} style={[styles.toggleBtn, active && styles.toggleBtnActive]}>
                  <Text style={[styles.toggleText, active && styles.toggleTextActive]}>
                    {key === 'nearest' ? 'Front' : '30 DTE'}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
        <Text style={styles.note}>{positioning.convention}</Text>
        {book ? (
          <>
            <View style={styles.stats}>
              <Stat label="Net GEX" value={formatExposure(book.netGex)} color={book.netGex >= 0 ? '#4ADE80' : '#F87171'} />
              <Stat label="Net DEX" value={formatExposure(book.netDex)} color="#7DD3FC" />
              <Stat label="Gamma flip" value={money(book.gammaFlip)} color="#F0ABFC" />
            </View>
            <View style={styles.stats}>
              <Stat label="Put wall" value={money(book.putWall)} color="#FB923C" />
              <Stat label="Call wall" value={money(book.callWall)} color="#C084FC" />
              <Stat label="Max pain" value={money(book.maxPain)} color="#E2E8F0" />
            </View>
            <Text style={styles.meta}>
              {scope === 'nearest' ? `Front expiry ${book.expiration} · ${book.dte} DTE` : `Through ${book.expiration} · ${book.dte} DTE`}
              {` · r ${(positioning.rate * 100).toFixed(2)}% · q ${(positioning.dividendYield * 100).toFixed(2)}%`}
            </Text>
          </>
        ) : (
          <Text style={styles.note}>No listed SPY expirations inside this window.</Text>
        )}
      </View>
      {book ? (
        <>
          <ExposureChart
            title="GEX by strike"
            side="gex"
            rows={book.byStrike}
            spot={positioning.spot}
            flip={book.gammaFlip}
            callWall={book.callWall}
            putWall={book.putWall}
          />
          <ExposureChart
            title="DEX by strike"
            side="dex"
            rows={book.byStrike}
            spot={positioning.spot}
            flip={book.gammaFlip}
            callWall={book.callWall}
            putWall={book.putWall}
          />
        </>
      ) : null}
    </View>
  );
};

function Stat({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={[styles.statValue, { color }]} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: {
    gap: 12,
  },
  card: {
    backgroundColor: '#111827',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#1F2937',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
  },
  titleBlock: {
    flex: 1,
  },
  title: {
    color: '#F8FAFC',
    fontSize: 16,
    fontWeight: '700',
  },
  regime: {
    fontSize: 12,
    fontWeight: '800',
    marginTop: 2,
    letterSpacing: 0.4,
  },
  note: {
    color: '#94A3B8',
    fontSize: 12,
    lineHeight: 18,
    marginTop: 8,
  },
  meta: {
    color: '#64748B',
    fontSize: 11,
    marginTop: 8,
  },
  stats: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
  stat: {
    flex: 1,
    backgroundColor: '#0F172A',
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 8,
  },
  statLabel: {
    color: '#94A3B8',
    fontSize: 10,
    fontWeight: '600',
  },
  statValue: {
    fontSize: 13,
    fontWeight: '800',
    marginTop: 3,
  },
  toggle: {
    flexDirection: 'row',
    backgroundColor: '#0F172A',
    borderRadius: 9,
    padding: 2,
  },
  toggleBtn: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 7,
  },
  toggleBtnActive: {
    backgroundColor: '#0284C7',
  },
  toggleText: {
    color: '#94A3B8',
    fontSize: 11,
    fontWeight: '700',
  },
  toggleTextActive: {
    color: '#F8FAFC',
  },
});
