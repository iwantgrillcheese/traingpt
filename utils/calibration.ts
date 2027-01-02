import type { WeekJson, UserParams } from '../types/plan';
import { WEEKDAYS } from '../types/athleteContext.ts';
import type { Sport } from '../mobile/src/utils/fitness';

const day = 86400000;
const protocols = {
  bike: 'On a trainer with power, warm up progressively for 15 min. Ride 20 min hard and evenly paced. Cool down easily for the remaining time. Record the 20 min average watts only.',
  run: 'Warm up for 10 min. Run 30 min at a hard, even, sustainable effort on flat ground. Cool down easily for the remaining time. Record the 30 min average pace as a field estimate.',
  swim: 'In a supervised metric pool warm up easily. Swim 400 m hard and evenly, recover fully for at least 5 min, then swim 200 m hard. Record both times. Cool down easily.',
};
export function calibrate(
  weeks: WeekJson[],
  p: UserParams,
  start: string,
  recent: Record<Sport, number>[] = [],
  measured: Partial<Record<Sport, string>> = {},
  permitted?:Sport[],
) {
  // Check each discipline separately. Missing logs convey uncertainty, not detraining.
  const regular = (sport: Sport) => recent.slice(0, 4).filter((w) => w[sport] >= 30).length >= 3;
  const first = Date.parse(start);
  const experienced = /^(advanced|intermediate)$/i.test(p.experience || '');
  const next = new Map<Sport, number>();
  const due = (sport: Sport, known: unknown) => {
    if (next.has(sport)) return next.get(sport)!;
    if (known) return Math.max(first, Date.parse(measured[sport] || start) + 42 * day);
    return first + (sport === 'swim' || regular(sport) ? 0 : 14) * day;
  };
  progressQuality(weeks, p);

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
  for (const [i, w] of weeks.entries()) {
    if (
      w.deload ||
      !/^base$|^build$/i.test(w.phase) ||
      Object.values(w.days)
        .flat()
        .some((s) => typeof s !== 'string' && s.type === 'race_day')
    )
      continue;

    let hardTests = 0;
    let landTest = false;
    const existingQuality = Object.values(w.days)
      .flat()
      .filter((x) => typeof x !== 'string' && /quality/.test(x.type || '')).length;
    let added = 0;
    for (const [date, slots] of Object.entries(w.days).sort(([a], [b]) => a.localeCompare(b))) {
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
        t < first ||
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
      const minutes = Number(s.durationMinutes);
      if (!(minutes >= 25)) continue;
      const known = sport === 'bike' ? p.bikeFtp : sport === 'run' ? p.runPace : p.swimPace;
      const ready =
        experienced &&
        !busy(t - day) &&
        !busy(t + day) &&
        hardTests < 2 &&
        (sport === 'swim' || !landTest) &&
        (existingQuality + added < 2 || /quality/.test(s.type || ''));
      let title = '',
        work = '',
        intensity = '',
        note = '';
      const dueDate = due(sport, known);
      const followup = !!known || next.has(sport);
      if (t >= dueDate) {
        const eligible = (permitted?.includes(sport) ?? true) && experienced && (sport !== 'swim' || p.swimComfort === 'strong');
        const test = eligible && ready && minutes >= (sport === 'swim' ? 40 : 45);
        // Leave a second opportunity before using an easy comparison. A missed
        // follow-up never replaces an existing quality prescription with a fake test.
        if (!test && ((eligible && (followup || t - dueDate < 14 * day)) || /quality/.test(s.type || '')))
          continue;
        next.set(sport, t + 42 * day);
        title = sport[0].toUpperCase() + sport.slice(1) + (test ? ' Benchmark' : ' Calibration');
        const easyWarm = Math.min(8, Math.max(5, minutes - 15));
        work = test
          ? sport === 'bike'
            ? `Warm up progressively for 15 min. Ride 20 min hard and evenly paced. Cool down easily for ${minutes - 35} min. Record the 20 min average watts only.`
            : sport === 'run'
              ? `Warm up for 10 min. Run 30 min at a hard, even, sustainable effort on flat ground. Cool down easily for ${minutes - 40} min. Record the 30 min average pace as a field estimate.`
              : protocols.swim
          : `Warm up easily for ${easyWarm} min. Spend 10 min at conversational effort with breaks as needed. Cool down easily for ${minutes - easyWarm - 10} min. Record distance, effort and heart rate if available.`;
        intensity = test
          ? 'Hard only if rested, healthy and familiar with this test. Otherwise keep the session easy.'
          : 'Easy throughout. Repeat under similar conditions to compare.';
        note = test
          ? (followup
              ? 'Review your zones. Skip if recently tested. '
              : 'Establish a starting point for your training zones. ') +
            'Log a completed test in Readiness → Benchmarks. Stay easy without time or equipment.'
          : 'Use this as a comparison, never as a threshold.';
        if (test && support && typeof support !== 'string') {
          Object.assign(support, {
            title: 'Easy Mobility',
            intensity: 'Easy',
            purpose: 'Recover gently after the benchmark.',
            coachNote: 'No lifting or hard efforts.',
            details: 'Purpose: Recover gently after the benchmark.\nWorkout: ' + support.durationMinutes + 'min. ' + support.durationMinutes + ' min gentle mobility; alternate comfortable ankle, hip and shoulder movement, no lifting.\nIntensity: Easy.\nCoach note: No lifting or hard efforts.',
          });
        }
        if (test) {
          dates.add(t);
          hardTests++;
          if (sport !== 'swim') landTest = true;
          if (!/quality/.test(s.type || '')) added++;
        }
      } else if (
        sport === 'bike' &&
        ready &&
        (permitted?.includes('bike') ?? true) &&
        p.bikeFtp &&
        minutes >= 40 &&
        t - first >= 14 * day &&
        i % 2 === 0 &&
        /^base$/i.test(w.phase)
      ) {
        title = 'Bike Threshold';
        intensity = Math.round(p.bikeFtp * 0.95) + '-' + p.bikeFtp + ' W during reps only.';
        work =
          `Warm up for 12 min, then 2 × 8 min near threshold with 4 min easy between. Cool down easily for ${minutes - 32} min.`;
        note = 'Keep both efforts even. Back off if form fades.';
        dates.add(t);
        landTest = true;
        added++;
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

// Work with actual slots after schedule repair and budgeting. Alternate priority
// on adjacent hard days instead of stacking a threshold run and ride.
function progressQuality(weeks: WeekJson[], p: UserParams) {
  if (p.planType === 'running') return;
  let bikeCount = 0,
    conflicts = 0;
  for (const w of weeks) {
    if (w.deload || !/^(build|peak)$/i.test(w.phase)) continue;
    const slots = Object.entries(w.days).flatMap(([date, items]) =>
      items.flatMap((s) =>
        typeof s !== 'string' && s.priority !== 'anchor' && /^(bike|run)_quality$/.test(s.type || '')
          ? [{ s, date }]
          : [],
      ),
    );
    const run = slots.find((x) => x.s.type === 'run_quality');
    const bike = slots.find((x) => x.s.type === 'bike_quality');
    if (!bike) continue;
    const adjacent = run && Math.abs(Date.parse(run.date) - Date.parse(bike.date)) <= day;
    const easy = adjacent ? (conflicts++ % 2 === 0 ? run : bike) : undefined;
    if (easy) {
      const s = easy.s,
        ride = s.sport === 'bike';
      Object.assign(s, {
        title: ride ? 'Bike Endurance' : 'Run Easy',
        type: ride ? 'bike_endurance' : 'run_easy',
        purpose: 'Aerobic support',
        intensity: 'Conversational',
        coachNote: 'Protect the adjacent key session.',
        details:
          'Purpose: Aerobic support.\nWorkout: ' +
          s.durationMinutes +
          'min comfortable ' +
          (ride ? 'spinning' : 'running') +
          '.\nIntensity: Conversational throughout.\nCoach note: Save energy for the key session.',
      });
      if (easy === bike) continue;
    }
    const s = bike.s;
    if (s.title !== 'Bike Threshold') continue;
    const minutes = Number(s.durationMinutes);
    const rep = Math.min(
      [6, 8, 10][Math.min(2, bikeCount++)],
      Math.floor((minutes - 18) / 2),
      /^peak$/i.test(w.phase) ? 8 : 10,
    );
    if (!(rep >= 3)) {
      Object.assign(s, {
        title: 'Bike Endurance',
        type: 'bike_endurance',
        purpose: 'Easy spin',
        intensity: 'Easy',
        coachNote: 'Stay comfortable.',
        details: minutes + 'min easy spinning.',
      });
      continue;
    }
    const work =
      'Warm up for 10 min. Ride 2 × ' +
      rep +
      ' min at controlled threshold with 3 min easy between. Cool down for ' +
      (minutes - 13 - 2 * rep) +
      ' min.';
    s.details = [
      'Purpose: Build sustainable bike power.',
      'Workout: ' + minutes + 'min. ' + work,
      'Intensity: ' + (s.intensity || 'Controlled hard effort during work intervals.'),
      'Coach note: Keep both efforts even. Finish easy if form deteriorates.',
    ].join('\n');
  }
}
