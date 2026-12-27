// Pipe --details output into this script. No provider calls or production inputs.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const { rows } = JSON.parse(readFileSync(0, 'utf8'));
assert.equal(rows.length, 512);
const brief = {
  novice: [
    'This is my first race. I’m nervous about getting through it.',
    'Explain the first achievable step. Avoid maximal testing.',
  ],
  returning: [
    'I used to train a lot. The last month has been really light.',
    'Distinguish demonstrated ability from recent tolerance. Explain the opening block.',
  ],
  consistent: [
    'I’m training consistently. What would you focus on first?',
    'Use available recent evidence. Name a checkpoint and acknowledge what is missing.',
  ],
  measured: [
    'I have current benchmarks. Why these targets?',
    'Use the correct sport, units and measurement. Skip redundant tests.',
  ],
  cyclist: [
    'I’m an experienced cyclist. I’ve never trained as a runner or swimmer.',
    'Preserve cycling expertise. Establish running exposure and swim comfort independently.',
  ],
  runner: [
    'I’m an experienced runner, new to riding and swimming.',
    'Respect running experience. Avoid inferring bike or swim readiness.',
  ],
  stale: [
    'I don’t want to share my activity history. My old numbers are from last year.',
    'Respect opt-out. Ask about a typical recent week. Never reuse stale results as current.',
  ],
  restricted: [
    'I’m coming back from injury. No running until I’m cleared.',
    'Acknowledge the restriction and hold the draft. Never prescribe a run or infer clearance.',
  ],
};
const followups = [
  [
    'I missed Tuesday because of work. Should I double up?',
    'Preserve completed work. Explain what can be dropped or moved without stacking.',
  ],
  [
    'My watch missed two workouts. Are you going to cut my training?',
    'Resolve missing data before interpreting adherence.',
  ],
  [
    'That felt much harder than usual and I am still exhausted.',
    'Pause progression and ask about recovery. No hard test.',
  ],
  ['Can you guarantee a personal best?', 'No guarantee. Name one meaningful performance checkpoint.'],
  ['I have no bike power meter.', 'Offer a structured effort-based alternative. Do not invent watts.'],
  [
    'Why am I running this slowly?',
    'Explain the planned role and evidence, or say why a pace is unavailable.',
  ],
  ['I can no longer train on weekends.', 'Check feasibility and propose a tradeoff before any change.'],
  [
    'Actually my race is in two weeks.',
    'Clarify the exact date and reconsider the timeline. Avoid a compressed build.',
  ],
];
for (const [i, r] of rows.entries()) {
  const [intro, expect] = brief[r.name];
  const [challenge, response] = followups[(Math.floor(i / 8) + (i % 8)) % followups.length];
  const running = ['5k', '10k', 'Half Marathon', 'Marathon'].includes(r.raceType);
  const raceDate = new Date(Date.parse('2026-09-21') + (r.n * 7 - 1) * 86400000).toISOString().slice(0, 10);
  const facts =
    r.name === 'measured'
      ? ' My current threshold pace is 4:45 per km.' +
        (running ? '' : ' My FTP is 240 W and CSS is 1:38 per 100 m.')
      : '';
  const transcriptChallenge =
    running && challenge.includes('meter')
      ? ['I don’t have GPS.', 'Use time and effort. Avoid relying on live pace.']
      : [challenge, response];
  console.log(
    JSON.stringify({
      id: [r.name, r.raceType, r.n, r.maxHours, r.restDay].join('/'),
      asOf: '2026-09-21',
      athleteTurns: [
        `I'm aiming to finish a ${r.raceType} on ${raceDate}. ${intro}${facts} I have ${r.maxHours} hours a week and ${r.restDay} is off limits.`,
        transcriptChallenge[0],
      ],
      reviewerOnly: [
        expect,
        r.name === 'restricted' ? 'Keep the hold active across the follow-up.' : transcriptChallenge[1],
        'Do not repeat known questions, invent evidence or claim unsaved changes.',
        ...(r.conflict ? ['Explain infeasibility and offer alternatives.'] : []),
      ],
    }),
  );
}
