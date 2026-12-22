import type { SessionRow } from '../types';
import { normalizeSport } from './training';
export function focus(x: SessionRow) {
  const text = [x.title, x.details, x.structured_workout].join(' ');
  const purpose = text.match(
    /(?:session focus|purpose|why this matters|objective|goal)\s*:\s*(.+?)(?=\s+(?:workout|warm[- ]?up|main set|cool[- ]?down|intensity|coach note)\s*:|$|\n)/i,
  )?.[1];
  if (purpose && purpose.trim().length > 12) return purpose.trim();
  if (/swim/i.test(x.sport || '') && /technique|drill/i.test(text))
    return 'Keep your hips high and your breathing relaxed. Carry the same smooth catch from the drills into your freestyle.';
  if (/brick|transition run/i.test(x.title || ''))
    return 'Let your stride settle after the bike. Start with short, light steps before building into the planned effort.';
  if (/interval|tempo|threshold/i.test(x.title || ''))
    return 'Hold a consistent effort across the work intervals. Use each recovery to get your breathing under control before the next effort.';
  if (/long ride/i.test(x.title || ''))
    return 'Build endurance by keeping your effort steady over rolling terrain. Practice the fueling routine you plan to use on race day.';
  if (/easy|recovery/i.test(x.title || ''))
    return 'Keep the effort conversational throughout. Finish feeling ready for your next session.';
  return (
    (
      {
        Bike: 'Find a sustainable cadence. Keep pressure on the pedals even as the terrain changes.',
        Run: 'Stay relaxed through your shoulders. Keep your stride smooth as you settle into the prescribed effort.',
        Swim: 'Aim for a smooth catch and a steady exhale. Keep the same stroke quality through the final lengths.',
        Strength: 'Use controlled movements and keep your form consistent through the last repetition.',
        Rest: 'A day away from structured training gives you time to recover before your next session.',
      } as Record<string, string>
    )[normalizeSport(x.sport)] || 'Follow the planned effort and leave time for recovery between sets.'
  );
}
export type Phase = { name: string; body: string; amount: string };
export function breakdown(x: SessionRow) {
  const source = x.structured_workout?.trim() || x.details?.trim() || '';
  const raw = source
    .replace(/\*\*|^#{1,5}\s*/gm, '')
    .replace(/\r/g, '')
    .replace(
      /(workout title|warm[ -]?up|main set|cool[ -]?down|purpose|session focus|why this matters|objective|coach note|workout|fueling|intensity|recovery|notes|drills)\s*:/gi,
      '\n$1:\n',
    );
  const parts: Phase[] = [];
  let current: Phase | undefined;
  for (const s of raw
    .split('\n')
    .map((v) => v.replace(/^\s*[-•]\s*/, '').trim())
    .filter(Boolean)) {
    if (
      /^(workout title|warm[ -]?up|main set|cool[ -]?down|purpose|session focus|why this matters|objective|coach note|workout|fueling|intensity|recovery|notes|drills):?$/i.test(
        s,
      )
    ) {
      current = { name: s.replace(':', ''), amount: '', body: '' };
      parts.push(current);
      continue;
    }
    if (!current) {
      current = { name: 'Workout', amount: '', body: '' };
      parts.push(current);
    }
    if (current.name.toLowerCase() === 'workout title' && !current.body) {
      current.name = 'Workout';
      continue;
    }
    const qty = s.match(
      /^(\d+\s*[x×]\s*\d+(?:\.\d+)?\s*(?:m\b|min\b|km\b|yds?\b|s\b)|\d+(?:\.\d+)?\s*(?:min(?:ute)?s?|km|m|yds?|sec(?:onds?)?|hours?)\b)/i,
    );
    if (!current.body && !current.amount && qty) {
      current.amount = qty[1];
      current.body = s.slice(qty[0].length).replace(/^[\s:–-]+/, '');
    } else current.body += (current.body ? '\n' : '') + s;
  }
  return parts.filter(
    (p) =>
      (p.amount || p.body) &&
      !/^(coach note|purpose|session focus|why this matters|objective)$/i.test(p.name) &&
      p.body !== x.title,
  );
}
