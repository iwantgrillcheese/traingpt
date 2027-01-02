import { parseRunHrZones } from '@/utils/runHrZones';

type Item = { title?: string; priority?: string; type?: string; durationMinutes?: number };
type Week = { startDate: string; phase: string; deload?: boolean; days: Record<string, (Item | string)[]> };
export type TourPlan = {
  weeks: Week[];
  params?: { raceDate?: string; planType?: string; bikeFtp?: number; bikeFTP?: number; runPace?: string; swimPace?: string; runHrZones?: unknown; finishGoal?: string };
};
type Row = { date: string; title?: string | null; duration?: number | null };

// Only explicit athlete-provided HR bounds are used. No inferred HR zones.
export function planTour(plan: TourPlan, selected: string, rows?: Row[]) {
  const p = plan.params || {};
  const ftp = p.bikeFtp ?? p.bikeFTP;
  const weeks = plan.weeks.map((w, i) => {
    const keys: string[] = [];
    let total = 0,
      race = false;
    for (const [date, items] of Object.entries(w.days)) {
      if (date === p.raceDate) race = true;
      for (const item of items) {
        if (typeof item === 'string') continue;
        const row = rows?.find((r) => r.date === date && r.title === item.title);
        const minutes = row?.duration ?? item.durationMinutes ?? 0;
        total += minutes;
        if (item.type === 'race_day') race = true;
        if (
          item.title &&
          (/^(anchor|key)$/.test(item.priority || '') ||
            /benchmark|calibration|threshold|race day/i.test(item.title))
        )
          keys.push(date + ' · ' + item.title + (minutes ? ' · ' + minutes + ' min' : ''));
      }
    }
    const phase = race ? 'Race week' : /taper/i.test(w.phase) ? 'Taper' : w.deload ? 'Deload' : w.phase;
    const focus =
      (
        {
          Base: 'Build a rhythm you can repeat. Finish easy sessions feeling like you could do more.',
          Build: 'Protect the key sessions and keep the days between them easy.',
          Peak: 'Rehearse race execution and practice your pacing.',
          Deload: 'Absorb the last block. Keep the lighter days light.',
          Recovery: 'Give yourself time to recover before adding more work.',
          Taper: 'Reduce fatigue and arrive fresh.',
          'Race week': 'Save your energy for the race.',
        } as Record<string, string>
      )[phase] ||
      'Follow the scheduled effort and leave room for recovery.';
    return { week: i + 1, start: w.startDate, phase, focus, keys, total };
  });
  const blocks: { first: number; last: number; phase: string }[] = [];
  for (const w of weeks) {
    const prev = blocks[blocks.length - 1];
    if (prev?.phase === w.phase) prev.last = w.week;
    else blocks.push({ first: w.week, last: w.week, phase: w.phase });
  }
  const index = Math.max(
    0,
    weeks.findIndex((w) => w.start === selected),
  );
  const targets = [
    ['Run threshold', p.runPace],
    ...(p.planType === 'running'
      ? []
      : [
          ['Bike FTP', ftp ? ftp + ' W' : undefined],
          ['Swim CSS', p.swimPace],
        ]),
  ].map(([label, v]) => ({ label, value: v || 'Not established' }));
  return {
    blocks,
    weeks,
    index,
    targets,
    zones: parseRunHrZones(p.runHrZones),
    goal: p.finishGoal,
  };
}
