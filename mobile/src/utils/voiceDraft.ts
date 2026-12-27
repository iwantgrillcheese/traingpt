export const raceOpening = "Hey, I’m Pip, your coach. I’m here to help you reach your race goal. What race are you aiming for, and when is it?";

export function openingInstructions(week: boolean) {
  const greeting = week
    ? "Hey, it’s Pip. How’s training going this week?"
    : raceOpening;
  return `Speak only this greeting in English, exactly as written, then wait for the athlete to answer. “${greeting}”`;
}

import { events as distances } from './planReview';
const levels = ['Beginner', 'Intermediate', 'Advanced'] as const;
export type Intake = {
  event: string;
  target: string;
  raceType: (typeof distances)[number];
  experience: (typeof levels)[number];
  raceDate: string;
  hours: number;
  restDay: string;
  doubles: boolean;
  notes: string;
  ftp?:string;
  css?:string;
  runThreshold?:string;
  runUnit?:string;
  restrictions?:string;
  runLevel?:string;
  bikeLevel?:string;
  swimLevel?:string;
  swimMinutes?:string;
  bikeMinutes?:string;
  runMinutes?:string;
};
export type Slot = {
  date: string;
  title: string;
  minutes: number;
  editable: boolean;
  shortenOnly?: boolean;
  slot: number;
  sport: string;
};
export type Change = { slot: number; date: string; minutes: number; reason: string };
export type Draft = { kind: 'intake'; value: Intake } | { kind: 'week'; value: Change };

function dateValid(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}
function week(value: string) {
  return Math.floor((Date.parse(value) / 86400000 + 3) / 7);
}
const validText = (s: unknown, max = 160) => typeof s === 'string' && s.trim().length > 0 && s.length <= max;

export function readDraft(name: string, args: string, today: string, slots?: Slot[]): Draft | null {
  try {
    const raw = JSON.parse(args);
    const v = !slots && name === 'draft_plan' ? {event:raw.raceType, target:'Finish', experience:'Beginner', hours:5, doubles:false, restDay:'Monday', notes:'Review proposed schedule', ...raw} : raw;
    if (
      !slots &&
      name === 'draft_plan' &&
      distances.includes(v.raceType) &&
      levels.includes(v.experience) &&
      dateValid(v.raceDate) &&
      v.raceDate > today &&
      Date.parse(v.raceDate) - Date.parse(today) <= 730 * 86400000 &&
      Number.isFinite(v.hours) &&
      v.hours >= 3 &&
      v.hours <= 20 &&
      typeof v.doubles === 'boolean' &&
      ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].includes(v.restDay) &&
      validText(v.event) &&
      validText(v.target) &&
      ['swimMinutes','bikeMinutes','runMinutes'].every(k=>v[k]===undefined||
        (typeof v[k]==='string' && /^\d{0,4}$/.test(v[k]) && Number(v[k])<=2400)) &&
      ['swimLevel','bikeLevel','runLevel'].every(k=>v[k]===undefined||['','new','returning','regular'].includes(v[k])) &&
      ['ftp','css','runThreshold','runUnit','restrictions'].every(k=>v[k]===undefined||(typeof v[k]==='string'&&v[k].length<=200)) &&
      validText(v.notes, 1600)
    )
      return { kind: 'intake', value: v };
    if (!slots || name !== 'propose_change' || !Number.isInteger(v.slot)) return null;
    const old = slots[v.slot];
    if (
      !old?.editable ||
      (old.shortenOnly && old.date !== v.date) ||
      old.date < today ||
      !dateValid(v.date) ||
      v.date < today ||
      !validText(v.reason, 400) ||
      week(v.date) !== week(old.date) ||
      !Number.isInteger(v.minutes) ||
      v.minutes < 20
    )
      return null;
    if (
      old.date === v.date
        ? v.minutes >= old.minutes
        : v.minutes !== old.minutes || slots.some((s) => s.date === v.date)
    )
      return null;
    return { kind: 'week', value: v };
  } catch {
    return null;
  }
}
