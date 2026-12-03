import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Line, Polyline, Rect, Text as SvgText } from 'react-native-svg';
import { Candle, KeyLevel } from '../types/trading';

interface SpyChartProps {
  candles: Candle[];
  keyLevels: KeyLevel[];
  width?: number;
  height?: number;
}

export const SpyChart: React.FC<SpyChartProps> = ({
  candles,
  keyLevels,
  width = 340,
  height = 210,
}) => {
  // Show the most recent 65 trading days (~3 months) for crisp mobile readability
  const visible = candles.slice(Math.max(0, candles.length - 65));
  if (visible.length === 0) return null;

  const padLeft = 10;
  const padRight = 52;
  const padTop = 14;
  const padBottom = 22;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const minPrice = Math.min(...visible.map((c) => c.low)) * 0.994;
  const maxPrice = Math.max(...visible.map((c) => c.high)) * 1.006;
  const priceSpan = Math.max(0.01, maxPrice - minPrice);

  const yForPrice = (price: number) =>
    padTop + ((maxPrice - price) / priceSpan) * plotH;

  const stepX = plotW / visible.length;
  const candleW = Math.max(2, Math.min(5, stepX * 0.62));

  // Build 20-day SMA polyline across visible candles
  const smaPoints: string[] = [];
  const startIdx = candles.length - visible.length;
  for (let i = 0; i < visible.length; i++) {
    const absIdx = startIdx + i;
    if (absIdx >= 19) {
      let sum = 0;
      for (let k = absIdx - 19; k <= absIdx; k++) {
        sum += candles[k].close;
      }
      const sma = sum / 20;
      const x = padLeft + i * stepX + stepX / 2;
      const y = yForPrice(sma);
      smaPoints.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    }
  }

  // Only draw key levels within the visible price range
  const visibleLevels = keyLevels
    .filter((lvl) => lvl.price >= minPrice && lvl.price <= maxPrice)
    .slice(0, 5);

  const firstDate = visible[0].date.slice(5);
  const midDate = visible[Math.floor(visible.length / 2)].date.slice(5);
  const lastDate = visible[visible.length - 1].date.slice(5);

  return (
    <View style={styles.container}>
      <View style={styles.legendRow}>
        <Text style={styles.chartTitle}>SPY Daily (Last {visible.length} Sessions)</Text>
        <View style={styles.legendItems}>
          <View style={[styles.dot, { backgroundColor: '#60A5FA' }]} />
          <Text style={styles.legendText}>SMA20</Text>
          <View style={[styles.dot, { backgroundColor: '#22C55E', marginLeft: 8 }]} />
          <Text style={styles.legendText}>Sup</Text>
          <View style={[styles.dot, { backgroundColor: '#EF4444', marginLeft: 8 }]} />
          <Text style={styles.legendText}>Res</Text>
        </View>
      </View>

      <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`}>
        {/* Key Levels */}
        {visibleLevels.map((lvl) => {
          const y = yForPrice(lvl.price);
          const color = lvl.type === 'support' ? '#22C55E' : '#EF4444';
          return (
            <React.Fragment key={lvl.id}>
              <Line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                stroke={color}
                strokeOpacity={0.55}
                strokeWidth={1}
                strokeDasharray="4,4"
              />
              <SvgText
                x={width - padRight + 4}
                y={y + 3}
                fontSize={9}
                fill={color}
                fontWeight="600"
              >
                {lvl.price.toFixed(0)}
              </SvgText>
            </React.Fragment>
          );
        })}

        {/* Candlesticks */}
        {visible.map((c, idx) => {
          const xCenter = padLeft + idx * stepX + stepX / 2;
          const isUp = c.close >= c.open;
          const color = isUp ? '#22C55E' : '#EF4444';
          const yHigh = yForPrice(c.high);
          const yLow = yForPrice(c.low);
          const yOpen = yForPrice(c.open);
          const yClose = yForPrice(c.close);
          const bodyTop = Math.min(yOpen, yClose);
          const bodyHeight = Math.max(1.5, Math.abs(yClose - yOpen));

          return (
            <React.Fragment key={c.date}>
              <Line
                x1={xCenter}
                y1={yHigh}
                x2={xCenter}
                y2={yLow}
                stroke={color}
                strokeWidth={1}
              />
              <Rect
                x={xCenter - candleW / 2}
                y={bodyTop}
                width={candleW}
                height={bodyHeight}
                fill={color}
                rx={0.5}
              />
            </React.Fragment>
          );
        })}

        {/* 20-Day SMA */}
        {smaPoints.length > 1 && (
          <Polyline
            points={smaPoints.join(' ')}
            fill="none"
            stroke="#60A5FA"
            strokeWidth={1.6}
          />
        )}

        {/* X-Axis date labels */}
        <SvgText x={padLeft} y={height - 4} fontSize={9} fill="#64748B">
          {firstDate}
        </SvgText>
        <SvgText
          x={padLeft + plotW / 2 - 12}
          y={height - 4}
          fontSize={9}
          fill="#64748B"
        >
          {midDate}
        </SvgText>
        <SvgText
          x={width - padRight - 26}
          y={height - 4}
          fontSize={9}
          fill="#64748B"
        >
          {lastDate}
        </SvgText>
      </Svg>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#111827',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#1F2937',
  },
  legendRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  chartTitle: {
    color: '#E2E8F0',
    fontSize: 13,
    fontWeight: '600',
  },
  legendItems: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    marginRight: 4,
  },
  legendText: {
    color: '#94A3B8',
    fontSize: 11,
  },
});
