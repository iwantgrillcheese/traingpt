import type { UserParams, WeekJson } from '../types/plan';
import { parseRunHrZones, withEasyHr } from './runHrZones.ts';
import { calculate, clock } from '../mobile/src/utils/fitness.ts';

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

const numericTarget = /\d\s*bpm\b|\d\s*W\b|\d\s*\/\s*(km|mi|100\s*m)\b|\bCSS(?: reference)?\s+\d+:\d\d\b/i;
const baselineCue = ' Conversational throughout. Take breaks as needed.';

// Match the two scaffold templates, not arbitrary workout ranges. Triathlon
// repeats the easy target in Workout and may prescribe a separate steady finish.
function scaffoldPace(prior: string, details: string, unit: string, at: (delta: number) => string) {
  const running = /^Approximately \d+:\d\d–\d+:\d\d\/(?:mi|km)(; conversational RPE 2–3\/10 takes priority over pace\.)$/.exec(prior);
  if (running) return { intensity: `Approximately ${at(75)}–${at(115)}/${unit}${running[1]}`, details };
  const tri = /^(\d+):(\d\d)\/(km|mi)-(\d+):(\d\d)\/\3$/.exec(prior);
  if (!tri) return;
  const width = (+tri[4] - +tri[1]) * 60 + +tri[5] - +tri[2];
  if (width !== (tri[3] === 'km' ? 24 : 40)) return;
  const range = (low: number, high: number) => `${at(low)}/${unit}-${at(high)}/${unit}`;
  const intensity = range(75, 115);
  return {
    intensity,
    details: details.replace(/^Workout:.*$/im, line => line.replace(prior, intensity)
      .replace(/(only progress toward |steady 70\.3 effort \()\d+:\d\d\/(?:km|mi)-\d+:\d\d\/(?:km|mi)/,
        (_, cue) => cue + range(35, 65))),
  };
}

function scaffoldPower(prior: string, details: string, ftp: number) {
  if (!/^\d+-\d+W \(65-75% FTP\)$/.test(prior)) return;
  const range = (low: number, high: number) =>
    `${Math.round(ftp * (low / 100))}-${Math.round(ftp * (high / 100))}W (${low}-${high}% FTP)`;
  return {
    intensity: range(65, 75),
    // Recovery and race-effort segments have their own percentages.
    details: details.replace(/^Workout:.*$/im, line =>
      line.replace(/Target \d+-\d+W \((\d+)-(\d+)% FTP\)\./g, (_, lo, hi) => `Target ${range(+lo, +hi)}.`)),
  };
}

function scaffoldSwim(prior: string, details: string, css: string) {
  const match = /^(?:Technique-first; CSS |Aerobic repeats guided by CSS )(\d+:\d\d(?:\s*\/\s*100\s*m)?)(?: is a reference, not the goal)?\.$/i.exec(prior);
  if (!match) return;
  return {
    intensity: prior.replace(match[1], css),
    details: details.replace(`Use CSS/threshold ${match[1]} only as a guide`, `Use CSS/threshold ${css} only as a guide`),
  };
}

// Only peel off this writer's own prefix. A numeric cap, rep target or
// other custom prescription is not a generic endurance guide.
function previousCue(prior: string, sport: Sport, quality: boolean, type: string) {
  if (sport === 'run' && type === 'run_easy' && /^\d{1,2}:[0-5]\d\s*\/\s*(mi|km)$/.test(prior))
    return '';
  const prefix = sport === 'bike'
    ? /^\d+-\d+W at endurance effort\.(?: |$)/
    : quality
      ? /^\d+:\d\d–\d+:\d\d\/(?:mi|km) during steady work only\.(?: |$)/
      : /^\d+:\d\d–\d+:\d\d\/(?:mi|km) at conversational effort\.(?: |$)/;
  const reference = /^Recent Strava reference ([\d:–]+(?: W|\/km|\/mi|\/100m)) \(activity averages, not a threshold\)\. (Use effort for work intervals|Stay conversational even if slower or easier)\.(?: |$)/;
  const match = reference.exec(prior);
  if (match && match[1].endsWith(' W') === (sport === 'bike') &&
      match[1].endsWith('/100m') === (sport === 'swim') && match[2].startsWith('Use') === quality)
    return prior.slice(match[0].length);
  if (sport === 'swim')
    return prior.replace(/^CSS reference \d+:\d\d(?:\s*\/\s*100\s*m)?\. Stay relaxed\.(?: |$)/i, '');
  return prior.replace(prefix, '');
}

export function applySessionTargets(weeks: WeekJson[], p: UserParams, rows: Row[], now: number) {
  const unit = p.paceUnit === 'km' ? 'km' : 'mi';
  const raw = typeof p.runPace === 'string' ? p.runPace.trim() : '';
  const pace = raw.replace(new RegExp(`\\s*(?:/|per)\\s*${unit}$`, 'i'), '');
  const threshold = calculate('run', pace, '', unit, '') ? pace.split(':').map(Number) : null;
  const ftp = calculate('bike', String(p.bikeFtp ?? ''), '', unit, '')?.value;
  const css = typeof p.swimPace === 'string' ? p.swimPace.trim() : '';
  const validCss = calculate('swim', css.replace(/\s*\/\s*100\s*m$/i, ''), '', unit, '');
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
      const detailTarget = s.details.match(/^Intensity:[ \t]*(.*)$/im)?.[1]?.trim() || '';
      let prior = s.intensity?.trim() || detailTarget;
      const stated = parseRunHrZones(p.runHrZones);
      const statedBpm = stated && [stated.easy, stated.threshold].some(range =>
        range && prior.includes(`${range.low}-${range.high} bpm`));
      if (statedBpm) continue;
      if (numericTarget.test(detailTarget) && detailTarget !== prior) continue;
      const suffix = prior.endsWith(baselineCue) ? baselineCue : '';
      const template = prior.slice(0, prior.length - suffix.length);
      let scaffold: { intensity: string; details: string } | undefined;
      if (sport === 'run' && threshold) {
        const at = (delta: number) =>
          clock(threshold[0] * 60 + threshold[1] + delta / (unit === 'km' ? 1.609344 : 1));
        if (!quality) scaffold = scaffoldPace(template, s.details, unit, at);
        prior = previousCue(prior, sport, quality, s.type || '');
        if (!quality || /tempo/i.test(s.title || ''))
          guide = quality
            ? at(35) + '–' + at(65) + '/' + unit + ' during steady work only.'
            : at(75) + '–' + at(115) + '/' + unit + ' at conversational effort.';
      } else if (sport === 'bike' && ftp) {
        if (!quality) {
          scaffold = scaffoldPower(template, s.details, ftp);
          prior = previousCue(prior, sport, quality, s.type || '');
          guide = Math.round(ftp * 0.65) + '-' + Math.round(ftp * 0.75) + 'W at endurance effort.';
        }
      } else if (sport === 'swim' && validCss) {
        scaffold = scaffoldSwim(template, s.details, css);
        prior = previousCue(prior, sport, quality, s.type || '');
        guide = 'CSS reference ' + css + '. Stay relaxed.';
      } else if (refs[sport]) {
        guide =
          'Recent Strava reference ' +
          refs[sport] +
          ' (activity averages, not a threshold). ' +
          (quality ? 'Use effort for work intervals.' : 'Stay conversational even if slower or easier.');
      }
      const easyHrNeeded = sport === 'run' && !!stated?.easy && /^(run_easy|long_run|brick_run)$/.test(s.type || '')
        && !/threshold|interval|never faster|cap at/i.test(prior);
      if (easyHrNeeded) {
        s.intensity = withEasyHr(scaffold ? scaffold.intensity + suffix : (guide && !numericTarget.test(prior) ? (guide + ' ' + prior).trim() : prior), stated);
        s.details = retainTarget(scaffold?.details ?? s.details, s.intensity);
        continue;
      }
      if (!scaffold && (!guide || numericTarget.test(prior))) continue;
      s.intensity = scaffold ? scaffold.intensity + suffix : (guide + ' ' + prior).trim();
      s.details = retainTarget(scaffold?.details ?? s.details, s.intensity);
    }
}

// A prose rewrite must not erase the reviewed prescription.
export function retainTarget(details: string, intensity?: string) {
  if (!intensity || !numericTarget.test(intensity)) return details;
  return /^Intensity:.*$/im.test(details)
    ? details.replace(/^Intensity:.*$/im, () => 'Intensity: ' + intensity)
    : details + '\nIntensity: ' + intensity;
}
