import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './helpers/load-ts.mjs';
const { readDraft, openingInstructions } = await load('mobile/src/utils/voiceDraft.ts');
const today = '2026-12-21';
const draft = {
  raceType: 'Half Ironman (70.3)',
  event: 'Oceanside',
  target: '4:45',
  raceDate: '2027-04-03',
  experience: 'Advanced',
  restDay: 'Tuesday',
  hours: 11,
  doubles: true,
  notes: 'Worried about the hills',
};
const slots = [
  { slot: 0, date: '2026-12-22', minutes: 60, editable: true },
  { slot: 1, date: '2026-12-23', minutes: 45, editable: false },
];
test('spoken goal and preferences survive intake; invalid inputs never reach review', () => {
  const parse = (overrides) => readDraft('draft_plan', JSON.stringify({ ...draft, ...overrides }), today);
  assert.deepEqual(JSON.parse(JSON.stringify(parse({}).value)), draft);
  for (const changes of [
    { raceDate: today },
    { raceDate: '2027-02-30' },
    { hours: 25 },
    { doubles: 'true' },
    { restDay: 'Never' },
    { experience: null },
    { target: '' },
  ])
    assert.equal(parse(changes), null);
  assert.equal(readDraft('draft_plan', JSON.stringify(draft), today, slots), null);
  assert.equal(readDraft('draft_plan', '{', today), null);
});
test('only within-week moves to empty dates or strictly shorter workouts pass review', () => {
  const parse = (changes) =>
    readDraft(
      'propose_change',
      JSON.stringify({ slot: 0, date: '2026-12-24', minutes: 60, reason: 'Travel', ...changes }),
      today,
      slots,
    );
  assert.equal(parse({}).kind, 'week');
  assert.equal(parse({ date: slots[0].date, minutes: 40 }).kind, 'week');
  for (const change of [
    { slot: 1 },
    { slot: 2 },
    { date: slots[1].date },
    { date: '2026-12-28' },
    { date: '2026-12-20' },
    { minutes: 45 },
    { date: slots[0].date, minutes: 65 },
    { date: slots[0].date, minutes: 15 },
  ])
    assert.equal(parse(change), null);
});
test('SDP route rejects anonymous and non-audio sessions before contacting provider', async () => {
  const route = await load(
    'app/api/voice-coach/route.ts',
    {
      '@/lib/supabase/server': {
        AuthError: class extends Error {},
        createRouteSupabaseClient: async () => ({}),
        requireUser: async () => ({ id: 'athlete' }),
      },
    },
    { OPENAI_API_KEY: 'mock' },
  );
  const post = (token) =>
    route.POST(
      new Request('https://example.org', {
        method: 'POST',
        headers: token ? { authorization: 'Bearer mock' } : {},
        body: JSON.stringify({ mode: 'intake', today, sdp: 'v=0 m=audio m=video' }),
      }),
    );
  assert.equal((await post(false)).status, 401);
  assert.equal((await post(true)).status, 400);
});

test('voice session opts in to athlete transcription only for supporting clients', async () => {
  const sessions = [];
  const route = await load(
    'app/api/voice-coach/route.ts',
    {
      '@/lib/supabase/server': {
        AuthError: class extends Error {},
        createRouteSupabaseClient: async () => ({}),
        requireUser: async () => ({ id: 'athlete' }),
      },
    },
    { OPENAI_API_KEY: 'mock' },
    {
      FormData,
      fetch: async (url, options) => {
        assert.equal(url, 'https://api.openai.com/v1/realtime/calls');
        sessions.push(JSON.parse(options.body.get('session')));
        return new Response('answer');
      },
    },
  );
  for (const transcribe of [undefined, true]) {
    const res = await route.POST(new Request('https://example.org', {
      method: 'POST',
      headers: { authorization: 'Bearer mock' },
      body: JSON.stringify({ mode: 'intake', today, sdp: 'v=0 m=audio', transcribe }),
    }));
    assert.equal(res.status, 200);
  }
  assert.equal(sessions[0].audio.input.transcription, undefined);
  assert.equal(sessions[1].audio.input.transcription.model, 'gpt-transcribe');
  assert.deepEqual(sessions[0].audio.input.turn_detection, sessions[1].audio.input.turn_detection);
  assert.deepEqual(sessions[1].output_modalities, ['audio']);
});

test('a mocked live call mutes, receives a draft, releases audio and never writes a plan', async () => {
  const { readFile } = await import('node:fs/promises');
  const { stripTypeScriptTypes } = await import('node:module');
  const vm = await import('node:vm');
  const context = vm.createContext({ setTimeout, clearTimeout, AbortController });
  const requests = [],
    sent = [],
    events = {},
    proposals = [],
    transcripts = [],
    captions = [];
  let callBody;
  let released = false,
    closed = false;
  const track = {
    enabled: true,
    stop() {
      this.enabled = false;
    },
  };
  const stream = {
    getTracks: () => [track],
    getAudioTracks: () => [track],
    release: () => {
      released = true;
    },
  };
  const channel = {
    addEventListener: (key, cb) => {
      events[key] = cb;
    },
    send: (s) => sent.push(JSON.parse(s)),
  };
  class Peer {
    addTrack() {}
    addEventListener() {}
    createDataChannel() {
      return channel;
    }
    async createOffer() {
      return { sdp: 'v=0 m=audio' };
    }
    async setLocalDescription() {}
    async setRemoteDescription() {
      events.open();
    }
    close() {
      closed = true;
    }
  }
  async function mock(values) {
    const m = new vm.SyntheticModule(
      Object.keys(values),
      function () {
        for (const [name, value] of Object.entries(values)) this.setExport(name, value);
      },
      { context },
    );
    await m.link(() => {});
    await m.evaluate();
    return m;
  }
  const rtc = await mock({ RTCPeerConnection: Peer, mediaDevices: { getUserMedia: async () => stream } });
  const api = await mock({
    apiFetch: async (url, options) => {
      requests.push(url);
      callBody = JSON.parse(options.body);
      return new Response('answer');
    },
  });
  const validator = await mock({ readDraft, openingInstructions });
  const source = await readFile(new URL('../mobile/src/lib/coachCall.ts', import.meta.url), 'utf8');
  const m = new vm.SourceTextModule(stripTypeScriptTypes(source), {
    context,
    importModuleDynamically: () => rtc,
  });
  await m.link((name) => (name === './api' ? api : validator));
  await m.evaluate();
  const call = m.namespace.connectCoach(
    { today },
    { status() {}, caption: (value) => captions.push(value), transcript: (value) => transcripts.push(value), proposal: (d) => proposals.push(d), failed: assert.fail },
  );
  try {
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(sent[0]?.type, 'response.create');
    assert.match(sent[0].response.instructions, /What race are you aiming for, and when is it\?/);
    assert.equal(sent[0].response.instructions, openingInstructions(false));
    assert.match(openingInstructions(true), /training going this week/);
    assert.doesNotMatch(openingInstructions(true), /What race/);
    call.mute(true);
    assert.equal(track.enabled, false);
    call.mute(false);
    assert.equal(track.enabled, true);
    assert.equal(callBody.transcribe, true);
    const emit = (type, item_id, extra = {}) =>
      events.message({ data: JSON.stringify({ type, item_id, content_index: 0, ...extra }) });
    const last = () => ({ ...transcripts.at(-1) });
    emit('input_audio_buffer.speech_started', 'first');
    assert.deepEqual(last(), { text: '', state: 'listening' });
    emit('input_audio_buffer.speech_stopped', 'first');
    assert.equal(last().state, 'processing');
    emit('conversation.item.input_audio_transcription.delta', 'first', { delta: 'I want ' });
    emit('conversation.item.input_audio_transcription.delta', 'first', { delta: '4:45' });
    assert.deepEqual(last(), { text: 'I want 4:45', state: 'processing' });
    emit('response.output_audio_transcript.delta', 'pip', { delta: 'Great goal!' });
    assert.equal(captions.at(-1), 'Great goal!');
    assert.equal(last().text, 'I want 4:45');
    emit('conversation.item.input_audio_transcription.completed', 'first', { transcript: 'I want 4:45.' });
    assert.deepEqual(last(), { text: 'I want 4:45.', state: 'complete' });
    emit('input_audio_buffer.speech_started', 'second');
    emit('conversation.item.input_audio_transcription.completed', 'first', { transcript: 'Old turn' });
    assert.deepEqual(last(), { text: '', state: 'listening' });
    emit('input_audio_buffer.speech_stopped', 'second');
    emit('conversation.item.input_audio_transcription.failed', 'second');
    assert.equal(last().state, 'unavailable');
    emit('input_audio_buffer.speech_started', 'third');
    emit('conversation.item.input_audio_transcription.completed', 'third', { transcript: 'April 3rd.' });
    assert.deepEqual(last(), { text: 'April 3rd.', state: 'complete' });
    emit('conversation.item.input_audio_transcription.delta', 'third', { delta: 'Unexpected late delta' });
    assert.equal(last().text, 'April 3rd.');
    events.message({
      data: JSON.stringify({
        type: 'response.done',
        response: {
          status: 'completed',
          output: [{ type: 'function_call', name: 'draft_plan', arguments: JSON.stringify(draft) }],
        },
      }),
    });
    assert.equal(proposals[0].value.event, 'Oceanside');
    assert.ok(released && closed && !track.enabled);
    assert.deepEqual(requests, ['/api/voice-coach']);
  } finally {
    call.close();
  }
});

test('a reviewed long session can shrink but cannot move or grow',()=>{
 const long=[{...slots[0],minutes:60,shortenOnly:true}];
 const change=(minutes,date=long[0].date)=>readDraft('propose_change',JSON.stringify({slot:0,date,minutes,reason:'Ease back in'}),today,long);
 assert.equal(change(35)?.value.minutes,35);
 for(const n of [19,60,75])assert.equal(change(n),null);
 assert.equal(change(60,'2026-12-24'),null);
 long[0].editable=false;
 assert.equal(change(30),null);
});

test('Pip walks through actual blocks, edited anchors and measured targets',async()=>{
 const {planTour}=await load('mobile/src/utils/planTour.ts');
 const weeks=['Base','Build','Build','Build','Build','Taper'].map((phase,i)=>{
  const date=new Date(Date.UTC(2027,0,4+7*i)).toISOString().slice(0,10);
  return {startDate:date,phase,deload:i===4,days:{[date]:[
   {title:'Long Run',priority:'anchor',durationMinutes:60},
   {title:'Easy Swim',priority:'support',durationMinutes:25}
  ]}};
 });
 const p={weeks,params:{bikeFtp:245,runPace:'4:30 / km',swimPace:'1:40 / 100m'}};
 const t=planTour(p,weeks[1].startDate,'170',[{date:weeks[1].startDate,title:'Long Run',duration:35}]);
 assert.equal(t.index,1);
 assert.equal(t.blocks.map(b=>b.phase+b.first+'-'+b.last).join(','),'Base1-1,Build2-4,Deload5-5,Taper6-6');
 assert.equal(t.weeks[1].keys.length,1);
 assert.match(t.weeks[1].keys[0],/Long Run · 35 min/);
 assert.equal(t.zones.bpm.join(','),'<145,145–152,153–161,162–169,170+');
 assert.equal(t.targets.map(x=>x.value).join(','),'4:30 / km,245 W,1:40 / 100m');
 const running=planTour({weeks,params:{planType:'running',raceDate:weeks[5].startDate}},'','');
 assert.equal(running.targets.length,1);
 assert.equal(running.targets[0].value,'Not established');
 assert.equal(running.zones,null);
 assert.equal(running.weeks[5].phase,'Race week');
});
