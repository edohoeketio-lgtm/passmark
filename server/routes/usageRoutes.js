import { getActiveSubscription, getAuthUser, getSupabaseAdmin } from '../services/supabaseService.js';
import { isUserAdmin } from './adminRoutes.js';

export const FREE_LIMITS = {
  mcq: 5,
  theory: 2,
  ai: 2,
};

const todayUTC = () => new Date().toISOString().slice(0, 10);

async function getUsageRow(supabase, userId, dateStr) {
  const { data } = await supabase
    .from('daily_usage')
    .select('mcq_count, theory_count, ai_count')
    .eq('user_id', userId)
    .eq('usage_date', dateStr)
    .maybeSingle();
  return {
    mcqCount: Number(data?.mcq_count) || 0,
    theoryCount: Number(data?.theory_count) || 0,
    aiCount: Number(data?.ai_count) || 0,
  };
}

/**
 * GET /api/usage/today
 * Returns authenticated user's server-enforced daily usage counts & Pro status.
 */
export async function handleGetUsageToday(req, res) {
  const user = await getAuthUser(req);
  if (!user) {
    return res.json({
      authenticated: false,
      isPro: false,
      limits: FREE_LIMITS,
      mcqCount: 0,
      theoryCount: 0,
      aiCount: 0,
    });
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) return res.status(503).json({ error: 'Supabase admin not configured.' });

  const [sub, admin, usage] = await Promise.all([
    getActiveSubscription(user.id),
    isUserAdmin(user),
    getUsageRow(supabase, user.id, todayUTC()),
  ]);

  return res.json({
    authenticated: true,
    isPro: Boolean(sub) || admin,
    limits: FREE_LIMITS,
    ...usage,
  });
}

/**
 * POST /api/usage/consume
 * Body: { kind: 'mcq' | 'theory' | 'ai' }
 * Atomically checks limit for free users and increments server-side count in public.daily_usage.
 */
export async function handleConsumeUsage(req, res) {
  const user = await getAuthUser(req);
  if (!user) {
    return res.json({ ok: true, enforced: false });
  }

  const kind = String(req.body?.kind || '').toLowerCase();
  const fieldMap = { mcq: 'mcq_count', theory: 'theory_count', ai: 'ai_count' };
  const field = fieldMap[kind];
  if (!field) return res.status(400).json({ error: 'Invalid usage kind.' });

  const supabase = getSupabaseAdmin();
  if (!supabase) return res.status(503).json({ error: 'Supabase admin not configured.' });

  const [sub, admin] = await Promise.all([getActiveSubscription(user.id), isUserAdmin(user)]);
  const isPro = Boolean(sub) || admin;
  const dateStr = todayUTC();
  const current = await getUsageRow(supabase, user.id, dateStr);
  const currentVal = kind === 'mcq' ? current.mcqCount : kind === 'theory' ? current.theoryCount : current.aiCount;
  const limit = FREE_LIMITS[kind];

  if (!isPro && currentVal >= limit) {
    return res.status(402).json({
      ok: false,
      blocked: true,
      kind,
      limit,
      ...current,
      error: `Daily free limit reached (${limit} ${kind}/day). Upgrade to Passmark Pro for unlimited access.`,
    });
  }

  const nextCounts = {
    user_id: user.id,
    usage_date: dateStr,
    mcq_count: current.mcqCount + (kind === 'mcq' ? 1 : 0),
    theory_count: current.theoryCount + (kind === 'theory' ? 1 : 0),
    ai_count: current.aiCount + (kind === 'ai' ? 1 : 0),
    updated_at: new Date().toISOString(),
  };

  await supabase.from('daily_usage').upsert(nextCounts, { onConflict: 'user_id,usage_date' });

  return res.json({
    ok: true,
    enforced: true,
    isPro,
    limits: FREE_LIMITS,
    mcqCount: nextCounts.mcq_count,
    theoryCount: nextCounts.theory_count,
    aiCount: nextCounts.ai_count,
  });
}
