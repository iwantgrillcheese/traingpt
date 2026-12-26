import type { WeekJson } from '../types/plan';
import { retimeWorkout, usefulMinimum } from './triathlonWeekBudget.ts';

const focuses = ['balanced', 'swim', 'bike', 'run', 'consistency'] as const;
type Focus = typeof focuses[number];
type Block = { focus: Focus; objective: string };
export type Strategy = { assessment: string; base: Block; build: Block; peak: Block };

export function coachModel(configured?: string) {
  const value = configured?.trim();
  return !value || /^gpt-4o(?:-2024-08-06)?$/.test(value) ? 'gpt-4.1' : value;
}

export function parseStrategy(input: string): Strategy | null {
  try {
    const value = JSON.parse(input);
    const clean = (s: unknown) => {
      if (typeof s !== 'string' || !s.trim() || s.length > 350) throw Error('Invalid coaching text');
      return s.trim();
    };
    const block = (b: Block): Block => {
      if (!focuses.includes(b.focus)) throw Error('Invalid focus');
      return { focus: b.focus, objective: clean(b.objective) };
    };
    return { assessment: clean(value.assessment), base: block(value.base), build: block(value.build), peak: block(value.peak) };
  } catch { return null; }
}

export function recentLoad(rows: Array<{ start_date?: string | null; moving_time?: number | null; sport_type?: string | null }>, now: number) {
  const weeks = Array.from({ length: 8 }, () => ({ swim: 0, bike: 0, run: 0 }));
  for (const row of rows) {
    const i = Math.floor((now - Date.parse(row.start_date ?? '')) / 604800000);
    const minutes = Math.round(Number(row.moving_time) / 60);
    if (!weeks[i] || !Number.isFinite(minutes) || minutes <= 0) continue;
    const sport = row.sport_type ?? '';
    if (/swim/i.test(sport)) weeks[i].swim += minutes;
    else if (/ride|cycling/i.test(sport)) weeks[i].bike += minutes;
    else if (/run/i.test(sport)) weeks[i].run += minutes;
  }
  return weeks;
}

// Transfer only easy minutes. Protect anchors, transitions, recovery and race weeks.
export function applyStrategy(week: WeekJson, strategy: Strategy): WeekJson {
  const phase = week.phase.toLowerCase();
  if (week.deload || (phase !== 'base' && phase !== 'build' && phase !== 'peak')) return week;
  const { focus } = strategy[phase];
  if (focus === 'balanced') return week;
  const items = Object.values(week.days).flat().filter((item): item is Exclude<typeof item, string> => typeof item !== 'string');
  if (items.some(s => s.type === 'race_day')) return week;
  const easy = items.filter(s => s.priority !== 'anchor' &&
    ['swim_technique','swim_endurance','bike_endurance','run_easy'].includes(s.type ?? ''));
  const donor = easy.find(s => s.sport !== focus && (s.durationMinutes ?? 0) >= usefulMinimum(s) + 5);
  const target = easy.find(s => s.sport === focus && (s.durationMinutes ?? 0) >= 30);
  if (!donor || (!target && focus !== 'consistency')) return week;
  return { ...week, days: Object.fromEntries(Object.entries(week.days).map(([date, slots]) =>
    [date, slots.map(s => s === donor ? retimeWorkout(donor, donor.durationMinutes! - 5)
      : target && s === target ? retimeWorkout(target, target.durationMinutes! + 5) : s)])) };
}
