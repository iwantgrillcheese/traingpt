// /mobile/src/utils/enrichPlan.ts
//
// Closes the iOS gap created by scaffold-first generation: plans created from
// the phone now run the same background enrichment loop the web client does.
// The plan is fully usable immediately (scaffold details are complete); this
// pass upgrades session details week by week while the app stays open. If the
// app is closed mid-run, remaining weeks keep their scaffold details — which
// are executable — and a newer plan generation supersedes any running loop.

import { apiFetch } from '../lib/api';

let activeFor: string | null = null;

export async function enrichPlanInBackground({
  planId,
  totalWeeks,
  userId,
}: {
  planId: string;
  totalWeeks: number;
  userId: string;
}): Promise<void> {
  if (!planId || !Number.isFinite(totalWeeks) || totalWeeks <= 0 || !userId) return;
  if (activeFor === planId) return;

  activeFor = planId;

  try {
    for (let weekIndex = 0; weekIndex < totalWeeks; weekIndex++) {
      if (activeFor !== planId) return; // superseded by a newer plan

      for (let attempt = 0; attempt < 2; attempt++) {
        if (activeFor !== planId) return;
        try {
          const response = await apiFetch('/api/enrich-week', {
            method: 'POST',
            body: JSON.stringify({ planId, weekIndex, clientUserId: userId }),
          });
          if (response.status === 401 || response.status === 403 || response.status === 404) return;
          const result = await response.json();
          if (response.ok && result.ok && !result.partial && !result.kept) break;
          if (response.status === 429) return;
        } catch {
          // One retry for transient network failures.
        }
        if (attempt === 0) await new Promise(resolve => setTimeout(resolve, 2000));
        else console.warn('[enrichPlan] standard details retained', { weekIndex });
      }
    }
  } finally {
    if (activeFor === planId) activeFor = null;
  }
}
