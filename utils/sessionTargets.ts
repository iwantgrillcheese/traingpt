import type { UserParams, WeekJson } from '../types/plan';
import { clock } from '../mobile/src/utils/fitness.ts';

type Row = {
  start_date: string | null;
  sport_type: string | null;
  moving_time: number | null;
  distance: number | null;
  average_watts?: number | null;
};
type Sport = 'bike' | 'swim' | 'run';

// Use the easier half of observed activity averages as context only. Never
// put these in threshold fields or let them suppress a calibration session.
function observed(rows: Row[], now: number, unit: string) {
  const samples: Record<Sport, Map<string, number>> = { bike: new Map(), run: new Map(), swim: new Map() };
  for (const r of rows) {
    const t = Date.parse(r.start_date || ''),
      sec = Number(r.moving_time),
      d = Number(r.distance);
    if (!Number.isFinite(t) || t > now || now - t > 56 * 86400000 || !Number.isFinite(sec) || sec < 1200)
      continue;
    const key = new Date(t).toISOString().slice(0, 10);
    const type = r.sport_type || '';
    if (/^(run|virtualrun)$/i.test(type) && d / sec >= 1 && d / sec <= 6)
      samples.run.set(key, (sec * 1000) / d);
    if (/^swim$/i.test(type) && d / sec >= 0.4 && d / sec <= 2) samples.swim.set(key, (sec * 100) / d);
    const watts = Number(r.average_watts);
    if (/^(ride|virtualride|bike|cycling)$/i.test(type) && sec >= 1800 && watts >= 40 && watts <= 600)
      samples.bike.set(key, watts);
  }
  return (sport: Sport) => {
    const a = [...samples[sport].values()].sort((x, y) => (sport === 'bike' ? y - x : x - y));
    if (a.length < 3) return;
    const mid = a[Math.floor(a.length / 2)],
      easy = a[Math.floor(a.length * 0.75)];
    if (Math.max(mid, easy) > 1.25 * Math.min(mid, easy)) return;
    const format = (n: number) =>
      sport === 'bike' ? String(Math.round(n)) : clock(n * (sport === 'run' && unit === 'mi' ? 1.609344 : 1));
    const range = [...new Set([Math.min(mid, easy), Math.max(mid, easy)].map(format))].join('–');
    return range + (sport === 'bike' ? ' W' : sport === 'swim' ? '/100m' : '/' + unit);
  };
}

export function applySessionTargets(weeks: WeekJson[], p: UserParams, rows: Row[], now: number) {
  const unit = p.paceUnit === 'km' ? 'km' : 'mi';
  const ref = observed(rows, now, unit);
  const refs = { run: ref('run'), bike: ref('bike'), swim: ref('swim') };
  for (const week of weeks)
    for (const s of Object.values(week.days).flat()) {
      if (typeof s === 'string' || !s.details || !s.sport || !['run', 'bike', 'swim'].includes(s.sport))
        continue;
      const sport = s.sport as Sport;
      if (
        !/^(run_easy|run_quality|long_run|brick_run|bike_endurance|bike_quality|long_ride|swim_technique|swim_endurance)$/.test(
          s.type || '',
        ) ||
        /benchmark|calibration|race day/i.test(s.title || '')
      )
        continue;
      const quality = /quality/.test(s.type || '');
      let guide = '';
      const pace = p.runPace?.match(/^(\d+):(\d\d)/);
      if (sport === 'run' && pace) {
        const at = (delta: number) =>
          clock(+pace[1] * 60 + Number(pace[2]) + delta / (unit === 'km' ? 1.609344 : 1));
        if (!quality || /tempo/i.test(s.title || ''))
          guide = quality
            ? at(35) + '–' + at(65) + '/' + unit + ' during steady work only.'
            : at(75) + '–' + at(115) + '/' + unit + ' at conversational effort.';
      } else if (sport === 'bike' && p.bikeFtp) {
        if (!quality)
          guide =
            Math.round(p.bikeFtp * 0.65) + '-' + Math.round(p.bikeFtp * 0.75) + 'W at endurance effort.';
      } else if (sport === 'swim' && p.swimPace) {
        guide = 'CSS reference ' + p.swimPace + '. Stay relaxed.';
      } else if (refs[sport]) {
        guide =
          'Recent Strava reference ' +
          refs[sport] +
          ' (activity averages, not a threshold). ' +
          (quality ? 'Use effort for work intervals.' : 'Stay conversational even if slower or easier.');
      }
      const prior = s.intensity || '';
      if (!guide || /\d\s*W\b|\d\s*\/\s*(km|mi|100m)\b/i.test(prior)) continue;
      const intensity = guide + ' ' + prior;
      s.intensity = intensity.trim();
      s.details = /^Intensity:.*$/im.test(s.details)
        ? s.details.replace(/^Intensity:.*$/im, () => 'Intensity: ' + s.intensity)
        : s.details + '\nIntensity: ' + s.intensity;
    }
}

// A prose rewrite must not erase the reviewed prescription.
export function retainTarget(details: string, intensity?: string) {
  if (!intensity || !/\d\s*W\b|\d\s*\/\s*(km|mi|100m)\b/i.test(intensity)) return details;
  return /^Intensity:.*$/im.test(details)
    ? details.replace(/^Intensity:.*$/im, () => 'Intensity: ' + intensity)
    : details + '\nIntensity: ' + intensity;
}
