// Run from mobile with node --test tests/history.cjs
const {test}=require('node:test')
const assert=require('node:assert/strict')
const ts=require('typescript')
const fs=require('node:fs')
require.extensions['.ts']=(mod,file)=>mod._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,file)
const {matchSessions,trainingLog,shift,period,monday,measure,sum}=require('../src/utils/history.ts')
const {decodeRouteCoordinates}=require('../src/utils/route.ts')
const x={id:'1',sport:'Run',date:'2026-12-20',duration:45}
const a={strava_id:10,start_date_local:x.date+'T22:00:00',start_date:'2026-12-21T06:00:00Z',sport_type:'TrailRun',moving_time:2640,distance:8046.72}
test('deduplicates imports and picks the closest same-day workout once',()=>{
const {sessions,unmatched}=matchSessions([{...x,id:'2',duration:60},x],[],[a,{...a}])
assert.equal(sessions[0].stravaActivity,undefined)
const log=trainingLog(sessions,[],unmatched)
assert.equal(log.length,1)
assert.equal(log[0].date,x.date)
assert.equal(measure(log,1),'5.0 mi')
})
test('explicit match wins even across days, manual completion adds no extra volume',()=>{
const {sessions,unmatched}=matchSessions([x,{...x,id:'2',date:'2026-12-21',strava_id:'10'}],[],[a])
assert.equal(sessions[1].stravaActivity,a)
assert.equal(sum(trainingLog(sessions,[{session_id:'2',status:'done'}],unmatched)),2640)
})
test('skipped, paused, too short and wrong sport stay unmatched',()=>{
for(const [s,d] of [[x,[{session_id:'1',status:'skipped'}]],[{...x,training_paused:true},[]],[{...x,duration:150},[]],[{...x,sport:'Bike'},[]]])assert.equal(matchSessions([s],d,[a]).unmatched.length,1)
})
test('manual completion estimates time only',()=>{
const rows=trainingLog([x],[{session_id:x.id,status:'done'}],[])
assert.equal(measure(rows,1),'—')
assert.equal(sum(rows),2700)
})
test('periods have no gaps across DST, leap day and month ends',()=>{
for(const day of ['2024-02-29','2026-03-08','2026-11-01','2026-12-30'])for(let r=0;r<4;r++){
const cuts=period(day,r,0)
assert.equal(cuts.at(-1),shift(day,1))
assert.equal(cuts[0],period(day,r,1).at(-1))
assert.equal(cuts.length,[8,5,13,13][r])
}
assert.equal(monday(x.date),'2026-12-14')
})
test('GPS coordinates, missing, truncated and stationary routes',()=>{
assert.deepEqual(decodeRouteCoordinates('_p~iF~ps|U_ulLnnqC'),[[38.5,-120.2],[40.7,-120.95]])
for(const s of ['','_p~i','????'])assert.equal(decodeRouteCoordinates(s),null)
})

const {focus,breakdown}=require('../src/utils/workout.ts')
test('swim prescription separates inline headers and retains distance sets',()=>{
  const session={sport:'Swim',title:'Swim Technique',structured_workout:'Workout Title: Swim Technique Improvement\nWarmup: - 5 min easy freestyle Main Set: - 15 min drill work\n- Drills: 1-arm swim\n- 5x50m relaxed swim, 20s rest Cooldown: - 5 min gentle backstroke'}
  const parts=breakdown(session)
  assert.deepEqual(parts.map(p=>p.name),['Warmup','Main Set','Drills','Cooldown'])
  assert.equal(parts[1].amount,'15 min')
  assert.match(parts[2].body,/5x50m relaxed swim, 20s rest/)
  assert.match(focus(session),/breathing/)
})
test('preserves explicit purpose separately and never invents workout blocks',()=>{
  assert.deepEqual(breakdown(x),[])
  const session={...x,details:'Purpose: Build aerobic endurance.\nMain Set: 40 min easy\nCoach note: old note'}
  assert.equal(focus(session),'Build aerobic endurance.')
  assert.deepEqual(breakdown(session),[{name:'Main Set',amount:'40 min',body:'easy'}])
})

const {runPaces,metricPace}=require('../src/utils/pace.ts')
test('converts both ends of a planned run pace and leaves other measurements alone',()=>{
  assert.equal(runPaces('35min easy at 6:27/km-7:07/km.',false),'35min easy at 10:23/mi-11:27/mi.')
  assert.equal(runPaces('6:27–7:07 min/km',false),'10:23–11:27/mi')
  assert.equal(runPaces('8:00 /mi',true),'4:58/km')
  assert.equal(runPaces('5:00 per kilometer',false),'8:03/mi')
  const unchanged='1:32/100m · 30 min · 4x400m · 10:15/mi · 1:05:00/km'
  assert.equal(runPaces(unchanged,false),unchanged)
})
test('run pace falls back to distance until independently selected',()=>{
  assert.equal(metricPace(),false)
  assert.equal(metricPace({distance_unit:'km'}),true)
  assert.equal(metricPace({distance_unit:'km',run_pace_unit:'mi'}),false)
  assert.equal(metricPace({distance_unit:'mi',run_pace_unit:'km'}),true)
})
