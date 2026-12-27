import type { WeekJson, UserParams } from '../types/plan';
import { WEEKDAYS } from '../types/athleteContext.ts';
import type { Sport } from '../mobile/src/utils/fitness';

const day = 86400000;
const protocols = {
  bike: 'On a trainer with power, warm up progressively for 15 min. Ride 20 min hard and evenly paced. Cool down easily for the remaining time. Record the 20 min average watts only.',
  run: 'Warm up for 10 min. Run 30 min at a hard, even, sustainable effort on flat ground. Cool down easily for the remaining time. Record the 30 min average pace as a field estimate.',
  swim: 'In a supervised metric pool warm up easily. Swim 400 m hard and evenly, recover fully for at least 5 min, then swim 200 m hard. Record both times. Cool down easily.',
};
export function calibrate(weeks: WeekJson[], p: UserParams, start: string) {
  const dates = new Set<number>();
  const blocked = p.athleteContext?.context;
  const weekday = (t: number) => WEEKDAYS[new Date(t).getUTCDay()];
  const busy = (t: number) =>
    dates.has(t) ||
    blocked?.recurringCommitments?.some((c) => c.day === weekday(t) && c.intensity !== 'easy');
  for (const w of weeks)
    for (const [date, slots] of Object.entries(w.days)) {
      if (
        slots.some(
          (s) =>
            typeof s === 'string' ||
            s.priority === 'anchor' ||
            /quality|long|brick|race|interval|threshold|commitment/i.test(s.type + ' ' + s.title),
        )
      )
        dates.add(Date.parse(date));
    }
  const rank = (slots: WeekJson['days'][string]) => {
    const s = slots.find((x) => typeof x !== 'string' && x.sport !== 'strength');
    return typeof s === 'object' ? ['bike', 'run', 'swim'].indexOf(s.sport || '') : 3;
  };
  const done = new Set<string>();
  for (const [i, w] of weeks.entries()) {
    if (
      i < 2 ||
      w.deload ||
      !/^base$|^build$/i.test(w.phase) ||
      Object.values(w.days)
        .flat()
        .some((s) => typeof s !== 'string' && s.type === 'race_day')
    )
      continue;
    const block = Math.floor((i - 2) / 8);
    let hardTest = false;
    for (const [date, slots] of Object.entries(w.days).sort((a, b) => rank(a[1]) - rank(b[1]))) {
      const t = Date.parse(date),
        s = slots.find((x) => typeof x !== 'string' && x.sport !== 'strength');
      const support = slots.find(
        (x) => typeof x !== 'string' && x.type === 'strength' && x.priority !== 'anchor',
      );
      if (
        !s ||
        typeof s === 'string' ||
        slots.length !== (support ? 2 : 1) ||
        s.priority === 'anchor' ||
        t - Date.parse(start) < 14 * day ||
        Date.parse(p.raceDate) - t < 21 * day ||
        blocked?.recurringCommitments?.some((c) => c.day === weekday(t)) ||
        blocked?.avoidHardTrainingDays?.includes(weekday(t)) ||
        (busy(t) && !['run_quality', 'bike_quality'].includes(s.type || ''))
      )
        continue;
      if (
        !/^(bike_quality|run_quality|bike_endurance|run_easy|swim_technique|swim_endurance)$/.test(
          s.type || '',
        )
      )
        continue;
      const sport = s.sport as Sport;
      if (!['bike', 'run', 'swim'].includes(sport)) continue;
      const key = block + sport,
        minutes = Number(s.durationMinutes);
      if (!(minutes >= 25)) continue;
      const known = sport === 'bike' ? p.bikeFtp : sport === 'run' ? p.runPace : p.swimPace;
      const ready =
        /intermediate|advanced/i.test(p.experience || '') && !busy(t - day) && !busy(t + day) && !hardTest;
      let title = '',
        work = '',
        intensity = '',
        note = '';
      if (!done.has(key) && (block > 0 || !known) && (i - 2) % 8 < 5) {
        const test = ready && minutes >= 45 && (sport !== 'swim' || p.swimComfort === 'strong');
        if (!test && /intermediate|advanced/i.test(p.experience || '') && (i - 2) % 8 < 3) continue;
        done.add(key);
        title = sport[0].toUpperCase() + sport.slice(1) + (test ? ' Benchmark' : ' Calibration');
        work = test
          ? protocols[sport]
          : 'Warm up easily, then spend 10 min at conversational effort with breaks as needed. Finish easy. Record distance, effort and heart rate if available.';
        intensity = test
          ? 'Hard only if rested, healthy and familiar with this test. Otherwise keep the session easy.'
          : 'Easy throughout. Repeat under similar conditions to compare.';
        note = test
          ? 'Enter a completed test in Readiness → Benchmarks. Skip the test if equipment or time is insufficient.'
          : 'Use this as a comparison, never as a threshold.';
        if (test && support && typeof support !== 'string') {
          Object.assign(support, {
            title: 'Easy Mobility',
            intensity: 'Easy',
            details: 'Gentle mobility after the benchmark. No lifting or hard efforts.',
          });
        }
        if (test) {
          dates.add(t);
          hardTest = true;
        }
      } else if (
        sport === 'bike' &&
        ready &&
        p.bikeFtp &&
        minutes >= 40 &&
        i % 2 === 0 &&
        /^base$/i.test(w.phase)
      ) {
        title = 'Bike Threshold';
        intensity = Math.round(p.bikeFtp * 0.95) + '-' + p.bikeFtp + ' W during reps only.';
        work =
          'Warm up for 12 min, then 2 × 8 min near threshold with 4 min easy between. Cool down easily for the remaining time.';
        note = 'Keep both efforts even. Back off if form fades.';
        dates.add(t);
        hardTest = true;
        s.type = 'bike_quality';
      } else continue;
      Object.assign(s, {
        title,
        intensity,
        purpose: title,
        coachNote: note,
        details: [
          'Purpose: ' + title,
          'Workout: ' + minutes + 'min. ' + work,
          'Intensity: ' + intensity,
          'Coach note: ' + note,
        ].join('\n'),
      });
    }
  }
  return weeks;
}
