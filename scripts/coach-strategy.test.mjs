import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './helpers/load-ts.mjs';
const { applyStrategy, parseStrategy, recentLoad, coachModel } = await load('utils/coachStrategy.ts');
const { countShortSessions, adaptNextWeek } = await load('utils/adaptNextWeek.ts');
const block = focus => ({ focus, objective: 'Develop aerobic endurance' });
const plan = { assessment: 'Strong bike', base: block('swim'), build: block('bike'), peak: block('consistency') };
const workout = (sport,type,durationMinutes) => ({sport,type,durationMinutes,details:'Workout: '+durationMinutes+'min.'});
const week = {phase:'Base',days:{Tue:[workout('bike','bike_endurance',50)],Wed:[workout('swim','swim_technique',40)],Sat:[{...workout('bike','long_ride',150),priority:'anchor'}]}};
const minutes = w => Object.values(w.days).flat().map(s=>s.durationMinutes);
test('phase changes easy minutes without touching anchors or adding load',()=>{
  assert.deepEqual([...minutes(applyStrategy(week,plan))],[45,45,150]);
  assert.deepEqual([...minutes(applyStrategy({...week,phase:'Build'},plan))],[55,35,150]);
  assert.deepEqual([...minutes(applyStrategy({...week,phase:'Peak'},plan))],[45,40,150]);
  assert.deepEqual(minutes(week),[50,40,150]);
  for(const special of [{deload:true},{phase:'Taper'},{phase:'Recovery'},{days:{Sun:[{type:'race_day'}]}}]){
    const guarded={...week,...special};
    assert.equal(applyStrategy(guarded,plan),guarded);
  }
});
test('malformed responses cannot inject durations or sports',()=>{
  assert.equal(parseStrategy('oops'),null);
  assert.equal(parseStrategy(JSON.stringify({...plan,peak:block('sprint')})),null);
  assert.equal(parseStrategy(JSON.stringify({...plan,minutes:900})).minutes,undefined);
  assert.equal(coachModel('gpt-4o-2024-08-06'),'gpt-4.1');
  assert.equal(coachModel('custom'),'custom');
});
test('recent load excludes stale, invalid and future activities',()=>{
  const rows=['2026-12-25','2026-01-01','bad','2026-12-27'].map(start_date=>({start_date,moving_time:3600,sport_type:'VirtualRide'}));
  const weeks=recentLoad(rows,Date.parse('2026-12-26'));
  assert.equal(weeks.reduce((sum,w)=>sum+w.bike,0),60);
});
test('mocked assessment sees athlete data and falls back offline',async()=>{
  const offline=await load('utils/requestCoachStrategy.ts');
  assert.equal(await offline.requestCoachStrategy({},8,[]),null);
  let sent;
  const mock=await load('utils/requestCoachStrategy.ts',{openai:{default:class {
    chat={completions:{create:async body=>{sent=body;return {choices:[{message:{content:JSON.stringify(plan)}}]};}}};
  }}},{OPENAI_API_KEY:'mock'});
  const strategy=await mock.requestCoachStrategy({bikeFTP:260,experience:'Advanced'},14,[]);
  assert.equal(strategy.base.focus,'swim');
  assert.equal(JSON.parse(sent.messages[1].content).ftp,260);
});
test('two materially short matches reduce one hard session, protecting completed work and race week',()=>{
  const row={duration:60,completedDurationMinutes:42};
  const shortMatchedSessions=countShortSessions([row,row,{duration:60},{duration:60,completedDurationMinutes:45}]);
  assert.equal(shortMatchedSessions,2);
  const inputs={shortMatchedSessions,plannedCount:4,completedCount:4,complianceRatio:1,missedAnchors:[]};
  const nextWeek={phase:'Build',days:{Tue:[{...workout('run','run_quality',45),title:'Intervals',details:'Hard repeats'}]}};
  const result=adaptNextWeek({inputs,nextWeek});
  assert.equal(result.changes.length,1);
  assert.doesNotMatch(result.week.days.Tue[0].details,/Hard repeats/);
  for(const overrides of [{shortMatchedSessions:1},{nextWeekIsRaceWeek:true},{nextWeekDeload:true},{completedNextWeekSessions:[{date:'Tue',title:'Intervals'}]}])
    assert.equal(adaptNextWeek({nextWeek,inputs:{...inputs,...overrides}}).changes.length,0);
});
