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
  assert.equal(strategy.fallback,true);assert.equal(strategy.model,'gpt-4.1');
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
test('Astra uses Responses once and preserves goal feedback, ignoring injected fields',async()=>{
 let request;
 const mod=await load('utils/requestCoachStrategy.ts',{openai:{default:class {
   responses={create:async body=>{request=body;return {output_text:JSON.stringify({...plan,goalReview:'Need recent splits',checkpoint:'Review the next brick',model:'forged'})}}};
 }}},{OPENAI_API_KEY:'mock'});
 const strategy=await mod.requestCoachStrategy({athleteNotes:'Oceanside 4:45',maxHours:10},16,[]);
 assert.equal(request.model,'gpt-6.3-astra');
 assert.equal(strategy.model,request.model);
 assert.equal(request.store,false);
 assert.equal(strategy.fallback,false);
 assert.equal(JSON.parse(request.input).notes,'Oceanside 4:45');
 assert.equal(strategy.goalReview,'Need recent splits');
});
test('base/build tradeoff depends on actual volume and preserves protected dates',async()=>{
 const {periodize}=await load('utils/coachStrategy.ts');
 const meta=Array.from({length:20},(_,i)=>({phase:i<8?'Base':i<16?'Build':i<18?'Peak':'Taper',deload:i%4===3,startDate:i}));
 const history=Array(6).fill({swim:60,bike:250,run:100});
 const count=(progression,exp='Advanced',logs=history)=> {
   const result=periodize(meta,{...plan,progression},exp,logs,10);
   assert.deepEqual([...result.slice(-4)],meta.slice(-4));
   assert.ok(result.every((w,i)=>w.deload===meta[i].deload && w.startDate===i));
   return result.filter(w=>w.phase==='Base').length;
 };
 assert.equal(count('foundation'),10);
 assert.equal(count('specific'),6);
 assert.equal(count('specific','Beginner'),8);
 assert.equal(count('specific','Advanced',[]),8);
 assert.equal(count('specific','Advanced',Array(6).fill({run:10,bike:0,swim:0})),8);
});
test('strong emphasis reallocates more than five minutes with no net growth',()=>{
 const w={...week,days:{Tue:[workout('bike','bike_endurance',60)],Wed:[workout('swim','swim_endurance',60)]}};
 assert.deepEqual([...minutes(applyStrategy(w,{...plan,base:{...plan.base,emphasis:'strong'}}))],[45,75]);
});

const fitness=await load('mobile/src/utils/fitness.ts');
const {evidence}=await load('mobile/src/utils/athleteEvidence.ts');
const {calibrate}=await load('utils/calibration.ts');
const today='2026-12-01';
test('confirmed results use canonical units, expire and only affect relevant targets',()=>{
 const run=fitness.calculate('run','8:03','','mi',today);
 assert.equal(run.value,300);
 assert.equal(fitness.liveTarget('Run Easy',[run],today,true),'5:47–6:11/km or slower at conversational effort');
 assert.equal(fitness.liveTarget('Run Benchmark',[run],today,true),null);
 assert.equal(fitness.calculate('power20','260','','mi',today).value,247);
 assert.equal(fitness.calculate('cssPair','6:20','3:00','km',today).value,100);
 assert.equal(fitness.calculate('cssPair','3:00','6:20','km',today),null);
 assert.equal(fitness.current([run],'run','2027-02-01'),undefined);
 assert.equal(fitness.history([run],'2026-11-30').length,0);
});
test('70.3 scenario is a sum including transitions with equivalent speed units',()=>{
 const s=fitness.scenario('70.3','1:40','30','5:00','6',true);
 assert.equal(s.total,1900+10800+6329+360);
 assert.equal(fitness.raceGoal('5:00:00'),18000);
 assert.equal(fitness.raceGoal('Finish'),null);
 assert.equal(fitness.scenario('70.3','1:40','0','5:00','6',true),null);
});
test('matched HR windows distinguish recent shape from prior moving bests and ride averages',()=>{
 const now=Date.parse(today);
 const activity=(age,sport_type,distance,moving_time)=>({start_date:new Date(now-age*86400000).toISOString(),sport_type,distance,moving_time,average_heartrate:150,average_watts:190});
 const e=evidence([activity(120,'Run',21100,5880),activity(3,'Ride',40000,4000),activity(7,'VirtualRide',35000,3600),...[3,7,35,48].map(age=>activity(age,'Run',5000,age>28?1800:1650))],now);
 assert.equal(e.bestRecordedRuns[1].movingTime,'1:38:00');
 assert.equal(e.recentRideCount,2);
 assert.equal(e.comparableRunPaces.last28DaysPerKm,'5:30');
 assert.equal(e.comparableRunPaces.prior28DaysPerKm,'6:00');
});
test('tests respect the first fortnight, deloads, recent numbers and athlete limits',()=>{
 const schedule=(experience,fields={},deload=false)=>{
 const weeks=[1,8,15].map(d=>({phase:'Base',deload,days:{['2026-12-'+String(d).padStart(2,'0')]:[{title:'Bike Endurance',...workout('bike','bike_endurance',50)}]}}));
 return calibrate(weeks,{experience,raceDate:'2027-03-01',...fields},today).map(w=>Object.values(w.days)[0][0].title);
 };
 assert.deepEqual(schedule('Advanced'),['Bike Endurance','Bike Endurance','Bike Benchmark']);
 assert.equal(schedule('Beginner')[2],'Bike Calibration');
 assert.equal(schedule('Advanced',{bikeFtp:250})[2],'Bike Threshold');
 assert.equal(schedule('Advanced',{},true)[2],'Bike Endurance');
 assert.equal(schedule('Advanced',{athleteContext:{context:{avoidHardTrainingDays:['Tuesday']}}})[2],'Bike Endurance');
});
test('reset week removes test instructions even if the original type was easy',()=>{
 for (const sport of ['swim','bike','run']){
 const nextWeek={phase:'Base',days:{Tue:[{...workout(sport,sport+'_easy',50),title:sport+' Benchmark',details:'Hard test'}]}};
 const inputs={plannedCount:5,completedCount:1,complianceRatio:.2,missedAnchors:[]};
 const session=adaptNextWeek({inputs,nextWeek}).week.days.Tue[0];
 assert.doesNotMatch(session.title+session.details,/Benchmark|Hard test/);
 assert.equal(session.durationMinutes,40);
 }
});

test('test dates follow each sport, skip protected weeks and respect recorded dates',()=>{
 const make=()=>Array.from({length:10},(_,i)=>{
  const date=new Date(Date.parse(today)+7*i*86400000).toISOString().slice(0,10);
  return {phase:'Base',deload:i===3,days:{[date]:[{title:'Swim Technique',...workout('swim','swim_technique',40)}]}};
 });
 const p={experience:'Advanced',swimComfort:'strong',raceDate:'2027-04-01'};
 const indices=(fields={},measured={})=>calibrate(make(),{...p,...fields},today,[],measured)
 .flatMap((w,i)=>Object.values(w.days)[0][0].title==='Swim Benchmark'?[i]:[]);
 assert.deepEqual(indices(),[0,6]);
 assert.deepEqual(indices({swimComfort:'developing'}),[]);
 assert.deepEqual(indices({swimPace:'1:40 / 100m'},{swim:'2026-11-10'}),[4]);
 assert.deepEqual(indices({experience:'Beginner'}),[]);
});
test('adjacent quality days alternate, reps fit the available minutes and recovery remains easy',()=>{
 const weeks=Array.from({length:5},(_,i)=>{
  const date=d=>new Date(Date.parse(today)+(i*7+d)*86400000).toISOString().slice(0,10);
  return {phase:'Build',days:{[date(0)]:[{title:'Run Threshold',...workout('run','run_quality',45)}],[date(1)]:[{title:'Bike Threshold',...workout('bike','bike_quality',40)}]}};
 });
 calibrate(weeks,{raceDate:'2027-04-01',planType:'triathlon',experience:'Advanced',bikeFtp:250,runPace:'5:00/km'},today);
 const hard=weeks.map(w=>Object.values(w.days).flat().filter(s=>s.title.includes('Threshold')));
 assert.deepEqual(hard.map(x=>x.length),[1,1,1,1,1]);
 assert.deepEqual(hard.map(x=>x[0].sport),['bike','run','bike','run','bike']);
 assert.match(hard[0][0].details,/2 × 6 min/);
 assert.match(hard[4][0].details,/2 × 10 min/);
 assert.match(hard[4][0].details,/7 min/);
});
