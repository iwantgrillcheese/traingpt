import type { WeekJson, WeekMeta } from '../types/plan';
import { retimeWorkout, usefulMinimum } from './triathlonWeekBudget.ts';

const focuses = ['balanced', 'swim', 'bike', 'run', 'consistency'] as const;
type Focus = typeof focuses[number];
type Block = { focus: Focus; objective: string; emphasis?: string };
export type Strategy = { assessment: string; progression?:string; goalReview?:string; checkpoint?:string; base: Block; build: Block; peak: Block };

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
      return { focus: b.focus, objective: clean(b.objective), emphasis:b.emphasis==="strong"?"strong":"normal" };
    };
    return { assessment: clean(value.assessment),
      progression: ['foundation','specific'].includes(value.progression) ? value.progression : 'standard',
      goalReview:value.goalReview ? clean(value.goalReview) : undefined,
      checkpoint:value.checkpoint ? clean(value.checkpoint) : undefined, base: block(value.base), build: block(value.build), peak: block(value.peak) };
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
    else if (/bike|ride|cycling/i.test(sport)) weeks[i].bike += minutes;
    else if (/run/i.test(sport)) weeks[i].run += minutes;
  }
  return weeks;
}

// Shift only the base/build boundary. Keep the race, taper, peak and recovery dates fixed.
export function periodize(meta: WeekMeta[], strategy: Strategy, experience: string, history: ReturnType<typeof recentLoad>, hours:number) {
  const regular = meta.filter(m => m.phase === 'Base' || m.phase === 'Build');
  if (regular.length < 8) return meta;
  const original = regular.filter(m => m.phase === 'Base').length;
  const sustained = history.slice(0,6).filter(w => w.swim+w.bike+w.run>=hours*60*.6).length >= 5;
  const offset = Math.min(3,Math.max(1,Math.round(regular.length * .12)));
  const shift = strategy.progression === 'foundation' ? offset :
    strategy.progression === 'specific' && sustained && /advanced|intermediate/i.test(experience) ? -offset : 0;
  if (!shift) return meta;
  const boundary = Math.min(regular.length-3,Math.max(3,original+shift));
  return meta.map((m,i) => !regular.includes(m) ? m : {...m,phase:i<boundary?'Base':'Build'});
}

export function applyStrategy(week: WeekJson, strategy: Strategy): WeekJson {
  const phase = week.phase.toLowerCase();
  if (week.deload || (phase !== 'base' && phase !== 'build' && phase !== 'peak')) return week;
  const {focus,emphasis}=strategy[phase];
  if (focus==='balanced') return week;
  type Slot = Exclude<WeekJson['days'][string][number],string>;
  const items = Object.values(week.days).flat().filter((item):item is Slot=>typeof item!=='string');
  if (items.some(s=>s.type==='race_day')) return week;
  const easy = items.filter(s=>s.priority!=='anchor' &&
    ['swim_technique','swim_endurance','bike_endurance','run_easy'].includes(s.type??''));
  const changes = new Map<Slot,number>();
  const donors = easy.filter(s=>s.sport!==focus).sort((a,b)=>(b.durationMinutes??0)-usefulMinimum(b)-((a.durationMinutes??0)-usefulMinimum(a)));
  const targets = easy.filter(s=>s.sport===focus && (s.durationMinutes??0)>=30);
  const minutes = (s:Slot)=>changes.get(s)??s.durationMinutes??0;
  const strong = emphasis==='strong';
  for(let n=0;n<(strong ? 3 : 1);n++){
    const donor=donors.find(s=>minutes(s)-5>=Math.max(usefulMinimum(s),.75*(s.durationMinutes??0)));
    const target=targets.find(s=>minutes(s)+5<=1.25*(s.durationMinutes??0));
    if(!donor || (!target && focus!=='consistency'))break;
    changes.set(donor,minutes(donor)-5);
    if(target)changes.set(target,minutes(target)+5);
  }
  if(!changes.size)return week;
  return {...week,days:Object.fromEntries(Object.entries(week.days).map(([date,slots])=>
    [date,slots.map(s=>typeof s!=='string'&&changes.has(s)?retimeWorkout(s,minutes(s)):s)]))};
}
