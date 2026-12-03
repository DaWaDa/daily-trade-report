export interface Candle {
  date: string; // YYYY-MM-DD
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export type LevelType = 'support' | 'resistance';

export interface KeyLevel {
  id: string;
  price: number;
  type: LevelType;
  touches: number;
  strength: number; // 1 - 100
  lastTouchedDate: string;
}

export type PatternType =
  | 'Double Top'
  | 'Double Bottom'
  | 'Head and Shoulders'
  | 'Inverse Head and Shoulders'
  | 'Ascending Triangle'
  | 'Descending Triangle'
  | 'Bull Flag'
  | 'Bear Flag';

export type PatternBias = 'bullish' | 'bearish';

export interface DetectedPattern {
  id: string;
  type: PatternType;
  bias: PatternBias;
  startDate: string;
  endDate: string;
  confidence: number; // 0 - 100
  keyPrice: number;
  description: string;
}

export interface PatternFrequency {
  type: PatternType;
  count: number;
  bias: PatternBias;
  lastSeenDate: string;
}

export type DirectionBias = 'BULLISH' | 'BEARISH' | 'NEUTRAL';

export type ForecastResult = 'correct' | 'wrong' | 'pending';

export interface DailyAssessment {
  date: string; // session the forecast is based on (last closed candle)
  forecastDate: string; // next trading day this direction applies to
  closePrice: number;
  dailyChangePct: number;
  direction: DirectionBias;
  confidence: number; // 0 - 100
  summary: string;
  reasons: string[];
  activePatterns: PatternType[];
  nearestSupport: number | null;
  nearestResistance: number | null;
  isIncremental: boolean;
  result: ForecastResult;
  actualClose: number | null;
  actualChangePct: number | null;
}

export type DataSourceMode = 'yahoo' | 'simulated';

export interface SpyArchive {
  version: number;
  symbol: 'SPY';
  dataSource: DataSourceMode;
  initializedAt: string;
  baselineStartDate: string;
  baselineEndDate: string;
  lastUpdatedDate: string;
  totalIncrementalUpdates: number;
  candles: Candle[];
  keyLevels: KeyLevel[];
  patterns: DetectedPattern[];
  patternFrequencies: PatternFrequency[];
  dailyAssessments: DailyAssessment[]; // newest first
}
