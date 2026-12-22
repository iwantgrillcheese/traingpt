import { createClient } from '@supabase/supabase-js';
import { review } from '@/utils/coachReview';
import { shiftDate } from '@/utils/planCoach';
export const maxDuration = 300;
export const dynamic = 'force-dynamic';
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get('authorization') !== 'Bearer ' + secret)
    return new Response(null, { status: 401 });
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key || !process.env.OPENAI_API_KEY) return new Response(null, { status: 503 });
  const db = createClient(url, key, { auth: { persistSession: false } });
  const now = new Date();
  let saved = 0,
    failed = 0;
  for (let offset = 0; ; offset += 20) {
    const page = await db
      .from('plans')
      .select('id,user_id,plan')
      .eq('plan->metadata->coaching->>version', '1')
      .or(
        'race_date.gte.' +
          shiftDate(now.toISOString().slice(0, 10), -1) +
          ',plan->params->secondaryEvent->>raceDate.gte.' +
          shiftDate(now.toISOString().slice(0, 10), -1),
      )
      .order('id')
      .range(offset, offset + 19);
    if (page.error) return new Response(null, { status: 503 });
    for (let i = 0; i < page.data.length; i += 4) {
      if (Date.now() - Number(now) > 235000)
        return Response.json({ saved, failed, incomplete: true }, { status: 503 });
      await Promise.all(
        page.data.slice(i, i + 4).map(async (row) => {
          try {
            const count = await review(db, row, now);
            saved += count;
          } catch {
            failed++;
          }
        }),
      );
    }
    if (page.data.length < 20) break;
  }
  return Response.json({ saved, failed }, { status: failed ? 503 : 200 });
}
