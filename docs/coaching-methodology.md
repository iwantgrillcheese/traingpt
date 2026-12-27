# TrainGPT coaching audit — 70.3 planning

## What we checked

This is a targeted review of public coaching guidance, sample schedules, field-test protocols and peer-reviewed research. It covers the deterministic planner, strategy prompt, voice intake and existing adaptation logic. It does not establish which commercial plan produces the best results. The schedule comparisons use synthetic athletes and no personal records.

## Findings and decisions

### 1. Test each sport when the result can inform training

[A published 16-week 70.3 plan](https://www.trainingpeaks.com/training-plans/triathlon/half-ironman/tp-565313/btf-coachs-70-3-training-plan) opens with swim testing. [Swim Smooth](https://blog.swimsmooth.com/p/get-your-pace-right) treats CSS as a pacing reference and suggests revisiting it every four to six weeks. [80/20 Endurance](https://www.8020endurance.com/intensity-guidelines-for-8020-triathlon/) also describes testing within ordinary workouts and recovery weeks. No source establishes an optimal universal test week.

The previous planner reserved two weeks before every test, then queued bike, run and swim in that order. It lost another week to recovery. The replacement evaluates each sport independently. A strong, experienced swimmer with metric pool access can test in the first eligible session. A 400 m and 200 m pair estimates CSS in seconds per 100 m as half the difference in times. Never use an ordinary easy swim to establish CSS.

[Joe Friel](https://www.trainingpeaks.com/learn/articles/joe-friel-s-quick-guide-to-setting-zones/) distinguishes whole-test running pace from the heart-rate sampling window. Use the average pace over the 30-minute time trial. [TrainingPeaks](https://help.trainingpeaks.com/hc/en-us/articles/204071934-How-to-Calculate-Threshold-Values-for-Power-Heart-Rate-or-Pace) describes the 95% estimate from a hard 20-minute power effort. Treat it as a field estimate, with [individual uncertainty](https://pubmed.ncbi.nlm.nih.gov/29801189/). Never derive FTP from an ordinary ride average.

### 2. Separate experience, recent training and practical constraints

[IRONMAN](https://www.ironman.com/training/getting-started/how-do-i-know-if-im-ready-ironman-703-triathlon) varies preparation time with prior fitness. Recent consistency and available hours answer different questions. A 12-hour ceiling does not establish tolerance for 12 hours. Whole-activity moving bests can indicate prior ability but can exclude stopped time. A fast historic brick run is useful context for Pip and cannot establish today's easy pace.

Product defaults, open to review

- For experienced riders and runners, at least 30 minutes in that discipline in three of the last four rolling weeks removes the initial 14-day buffer. Missing history retains the buffer. This low bar is a scheduling heuristic, not clearance for a maximal effort.
- Tests replace existing eligible work. Allow at most one bike or run test and at most two tests overall in a week. Avoid adjacent hard days and anchors, protected commitments, deloads, peak, taper and the last three weeks before the main race. Keep a conflicting optional strength slot light.
- Beginners receive conversational comparisons. Less confident swimmers do not get maximal swim tests. Formal tests require sufficient time and familiarity. A missed opportunity can remain unfilled.
- Look for a reassessment after 42 days from a known measurement or scheduled check. This is a planning interval. A calendar entry does not confirm completion. Skip a repeat when recently retested. Confirmed values remain eligible for eight weeks.

### 3. Distribute effort and progress individual workouts

A [2024 meta-analysis](https://pubmed.ncbi.nlm.nih.gov/38717713/) found a polarized-training advantage for peak oxygen uptake in some settings, without consistent superiority across other outcomes. A polarized mix emphasizes easy and high intensity with little middle intensity. A pyramidal mix uses more moderate than high intensity. Threshold-focused training concentrates more work near threshold. Counting workouts alone cannot distinguish the three.

Keep most time aerobic. In the standard triathlon build, when the key bike and run land within one day, alternate which gets the hard assignment and keep the other conversational. Bike threshold sessions progress through two 6-, 8- and 10-minute efforts as space permits. Peak caps each effort at eight minutes. Keep warm-up, recovery and cooldown inside the allocated minutes. These doses are coaching choices. No exact intensity ratio is guaranteed. The counter tracks scheduled opportunities, not success.

### 4. Build race skills and preserve rhythm through recovery

[Scientific Triathlon](https://scientifictriathlon.com/triathlon-training-principles/) explains specificity. Build and peak 70.3 rides include sustainable race-effort periods, fueling and position practice, with a controlled transition to running. A goal split is a scenario. The coach must identify missing course, climate or execution evidence before judging feasibility. There is no automatic course ingestion or terrain model.

[Wang et al.](https://doi.org/10.1371/journal.pone.0282838) found support across endurance studies for progressively reducing volume while retaining intensity and frequency, with a 41–60% reduction an effective range. The pooled evidence does not prescribe a particular triathlete's weekly total. The prior long-course scaffold removed several sessions and replaced the long run with a short easy run. For half and full distance plans of at least ten weeks and nine available hours, preserve more short sessions and reduced anchors where constraints permit. Race week remains separate. The regression check applies to the 12-hour example only.

### 5. Adapt from execution and athlete feedback

[Deeper monitoring evidence](https://pubmed.ncbi.nlm.nih.gov/26423706/) supports asking about subjective well-being alongside recorded metrics. Pip should ask about fatigue, perceived effort and conditions when heart rate and pace disagree. Existing automatic rules can ease a week after missed or materially shortened sessions. Resetting a benchmark also removes its hard prescription. No automatic upward rewrite based on heart rate, a single workout or a PR. The current product does not capture a validated fatigue score. Changes to confirmed results appear as guidance on supported upcoming mobile sessions and in newly generated plans.

## Regression examples

Both fixtures use a 16-week 70.3, advanced experience, strong swimming, no current tests, Mondays off and a 12-hour maximum. Week one begins Monday. No model is required.

| Fixture | First CSS | First bike | First run | Next CSS |
| --- | --- | --- | --- | --- |
| Previous queue, no recent history | 6 | 3 | 5 | — |
| New schedule, no recent history | 1 | 5 | 3 | 7 |
| New schedule, consistent recent training | 1 | 1 | 2 | 7 |

The run precedes the bike in the missing-history example because Wednesday is eligible before Thursday and week four is lighter. The timing reflects calendar constraints. Weekly minutes in the two new fixtures are identical. Training history changes eligibility here, while actual volume personalization still depends on strategy, availability and adaptation. Week 14 to week 15 went from 605 → 125 minutes to 605 → 288. Week 16 includes a 330-minute race placeholder, excluded from the taper comparison.

## Remaining validation

Run npm run test:plans, npm run test:athlete-context and npm run plan:quality. On a device, check the voice opening, permission to share history, result persistence, units and easy alternatives. Before treating this as an outcomes-based coaching model, compare planned versus completed intensity minutes across sports, collect effort feedback, track skipped tests and review athlete-level changes with an endurance coach. Prioritize rescheduling missed tests and limiting the opening workload when historical training falls well below available time.
