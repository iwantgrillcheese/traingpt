/** Explicit first-party bounds. Never derived from age, max HR, or activity averages. */
export type BpmRange = { low: number; high: number };

export type RunHrZones = {
  /** True easy / long-run bounds the athlete supplied. */
  easy?: BpmRange;
  /** True threshold bounds for longer work intervals only. */
  threshold?: BpmRange;
};

const MIN_BPM = 40;
const MAX_BPM = 220;

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function bpmRange(value: unknown): BpmRange | undefined {
  if (!isRecord(value)) return undefined;
  const { low, high } = value;
  if (typeof low !== 'number' || typeof high !== 'number') return undefined;
  if (!Number.isInteger(low) || !Number.isInteger(high)) return undefined;
  if (low < MIN_BPM || high > MAX_BPM || low >= high) return undefined;
  if (high - low < 4 || high - low > 40) return undefined;
  return { low, high };
}

/** Missing or invalid input is absence, not a fabricated zone. */
export function parseRunHrZones(raw: unknown): RunHrZones | undefined {
  if (raw == null) return undefined;
  if (!isRecord(raw)) return undefined;
  const easy = bpmRange(raw.easy);
  const threshold = bpmRange(raw.threshold);
  if (easy && threshold && easy.high > threshold.low) return undefined;
  if (!easy && !threshold) return undefined;
  return { ...(easy ? { easy } : {}), ...(threshold ? { threshold } : {}) };
}

export function formatBpm(range: BpmRange): string {
  return `${range.low}-${range.high} bpm`;
}

function statedZones(zones?: RunHrZones): RunHrZones | undefined {
  return parseRunHrZones(zones);
}

export function withEasyHr(base: string, zones?: RunHrZones): string {
  const easy = statedZones(zones)?.easy;
  if (!easy) return base;
  const hr = `Easy HR ${formatBpm(easy)} (your stated easy zone).`;
  if (!base.trim()) return `${hr} Conversational RPE 2–3/10 takes priority if heart rate and effort disagree.`;
  return `${hr} Pace/RPE is secondary: ${base}`;
}

export function withThresholdHr(base: string, zones?: RunHrZones): string {
  const stated = statedZones(zones);
  if (!stated?.threshold) return base;
  const hr = `Threshold HR ${formatBpm(stated.threshold)} during longer work intervals only.`;
  const easy = stated.easy ? ` Easy portions stay at ${formatBpm(stated.easy)}.` : '';
  if (!base.trim()) return hr + easy;
  return `${hr}${easy} Pace/RPE is secondary: ${base}`;
}

const EASY_RUN = new Set(['long_run', 'run_easy', 'brick_run', 'run_opener']);

/** Short strides stay pace/RPE. Longer threshold work may use a stated threshold zone. */
export function intensityWithRunHr(type: string, intensity: string, workout: string, params: { runHrZones?: RunHrZones }): string {
  const zones = statedZones(params?.runHrZones);
  if (!zones) return intensity;
  if (type === 'run_quality') {
    // RPE 6 steady tempo is not threshold work, even when labeled controlled.
    const longerThreshold = /controlled threshold/i.test(workout) && !/stride/i.test(workout);
    if (!longerThreshold) return intensity;
    return withThresholdHr(intensity, zones);
  }
  if (EASY_RUN.has(type)) return withEasyHr(intensity, zones);
  return intensity;
}
