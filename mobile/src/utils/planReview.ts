import { calculate, clock, type Sport } from './fitness';
export const events = [
  'Sprint',
  'Olympic',
  'Half Ironman (70.3)',
  'Ironman (140.6)',
  '5k',
  '10k',
  'Half Marathon',
  'Marathon',
] as const;
export const disciplines: Sport[] = ['swim', 'bike', 'run'];
export const runOnly = (race: string) => /^(5k|10k|half marathon|marathon)$/i.test(race);
export const levels = ['new', 'returning', 'regular'] as const;
export type Review = {
  levels: Partial<Record<Sport, (typeof levels)[number]>>;
  minutes: Partial<Record<Sport, string>>;
  longest?: Partial<Record<Sport,string>>;
  recall?:boolean;
  power: boolean;
  safety: 'pending' | 'clear' | 'hold';
};
export const blankReview = (): Review => ({ levels: {}, minutes: {}, power: false, safety: 'pending' });
export type Numbers = { ftp: string; css: string; pace: string; unit: 'km' | 'mi' };
export function parseNumbers(values: Numbers, running: boolean) {
  const { ftp } = values;
  const css = values.css.trim().replace(/\s*\/\s*100\s*m$/i, '');
  const suffix = /\s*(?:\/|per)\s*(mi(?:le)?|km)$/i;
  const label = values.pace.trim().match(suffix)?.[1];
  const unit = label ? (/^mi/i.test(label) ? 'mi' : 'km') : values.unit;
  const pace = values.pace.trim().replace(suffix, '');
  const bike = !running && ftp.trim() ? calculate('bike', ftp, '', unit, '') : null;
  const swim = !running && css.trim() ? calculate('swim', css, '', unit, '') : null;
  const run = pace.trim() ? calculate('run', pace, '', unit, '') : null;
  if (!running && ftp.trim() && !bike) return { error: 'Check FTP in watts or leave it blank.' };
  if (!running && css.trim() && !swim) return { error: 'Enter CSS as M:SS per 100 m or leave it blank.' };
  if (pace.trim() && !run)
    return { error: 'Enter threshold pace as M:SS per ' + unit + ' or leave it blank.' };
  return {
    bikeFTP: bike?.value,
    swimPace: swim ? clock(swim.value) + ' / 100m' : undefined,
    runPace: run ? pace.trim() + ' / ' + unit : undefined,
    paceUnit: unit,
  };
}
