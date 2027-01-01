import { createHash } from 'node:crypto';
import type { UserParams } from '../types/plan';
import type { SessionRow } from './convertPlanToSessions';

type Row = Pick<SessionRow, 'date' | 'sport' | 'title' | 'duration' | 'raw'>;
type Gap = { sport: 'bike' | 'run'; title: string; peak: number; target: number };

function preRaceTraining(row: Row, raceDate: string) {
  return row.date < raceDate && row.raw?.type !== 'race_day' && (row.duration ?? 0) > 0;
}

export function raceBuildGaps(rows: Row[], raceDate: string, floors: { longRide: number; longRun: number }) {
  const gaps: Gap[] = [];
  for (const sport of ['bike', 'run'] as const) {
    const title = sport === 'bike' ? 'Long Ride' : 'Long Run';
    const target = sport === 'bike' ? floors.longRide : floors.longRun;
    const peak = Math.max(0, ...rows.filter(s => preRaceTraining(s, raceDate) && s.sport === sport && s.title === title)
      .map(s => s.duration ?? 0));
    if (peak < target) gaps.push({ sport, title, peak, target });
  }
  return gaps;
}

export function deliveredLoad(rows: { date: string; duration?: unknown; raw?: { type?: string } }[], raceDates: string[], startDate: string, cap: number) {
  const selected = new Set(raceDates.filter(Boolean));
  const totals = new Map<number, number>();
  for (const row of rows) {
    if (row.raw?.type === 'race_day' && selected.has(row.date)) continue;
    if (typeof row.duration !== 'number' || !Number.isFinite(row.duration) || row.duration < 0) return { invalid: true, over: false };
    const week = Math.floor((Date.parse(row.date) - Date.parse(startDate)) / 604800000);
    totals.set(week, (totals.get(week) ?? 0) + row.duration);
  }
  return { invalid: false, over: [...totals.values()].some((minutes) => minutes > cap) };
}

// Guidance only. Never a reason to reject a selected race date.
export function recommendedBuildWeeks(raceType: string) {
  const family = raceType.toLowerCase();
  if (/140\.6/.test(family) || (/ironman/.test(family) && !/half|70\.3/.test(family))) return 24;
  if (/70\.3|half iron/.test(family) || (/marathon/.test(family) && !/half/.test(family))) return 16;
  if (/half marathon|olympic/.test(family)) return 12;
  if (/10k|sprint/.test(family)) return 8;
  if (/5k/.test(family)) return 6;
  return 8;
}

// Confirm only the disclosed shortfalls and effective inputs, not undisclosed
// generated sessions. Supporting minutes can change: each regeneration must
// pass the gates again and the actual calendar must be independently approved.
// This fingerprint is not an authorization credential.
export function constrainedPlanOffer(input: {
  userId: string;
  params: UserParams;
  startDate: string;
  v2: boolean;
  coachingReview: unknown;
  useStravaHistory: boolean;
  gaps: Gap[];
}, rows: Row[], checked: { ok: boolean; warnings: string[] }, acceptance: unknown) {
  if (!checked.ok || !input.gaps.length || input.gaps.some(g => g.peak <= 0)) return;
  if (!['swim', 'bike', 'run'].every(sport =>
    rows.some(row => row.sport === sport && preRaceTraining(row, input.params.raceDate)))) return;
  // These scheduling violations can be warnings even with a passing score.
  if (checked.warnings.some(w => /training scheduled on (unavailable|selected rest) day|two-a-days are disabled/.test(w)))
    return;
  const totals = new Map<number, number>();
  for (const row of rows) {
    if (row.raw?.type === 'race_day') continue;
    const week = Math.floor((Date.parse(row.date) - Date.parse(input.startDate)) / 604800000);
    const minutes = (totals.get(week) ?? 0) + (row.duration ?? 0);
    if (minutes > Math.round(input.params.maxHours * 60)) return;
    totals.set(week, minutes);
  }
  // JSON object key order is not significant when a client resubmits.
  const payload = JSON.stringify(input, (_, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))
      : value);
  const token = createHash('sha256').update('constrained-plan:v1:').update(payload).digest('base64url');
  return { token, accepted: acceptance === token };
}
