import { getAuthUser, getSupabaseAdmin } from '../services/supabaseService.js';

const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'edohoeketio@gmail.com').trim().toLowerCase();

export async function isUserAdmin(user) {
  if (!user) return false;
  if ((user.email || '').trim().toLowerCase() === ADMIN_EMAIL) return true;
  const supabase = getSupabaseAdmin();
  if (!supabase) return false;
  const { data } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .maybeSingle();
  return data?.role === 'admin';
}

async function requireAdmin(req, res) {
  const user = await getAuthUser(req);
  if (!user) {
    res.status(401).json({ error: 'Authentication required.' });
    return null;
  }
  const ok = await isUserAdmin(user);
  if (!ok) {
    res.status(403).json({ error: 'Admin access denied.' });
    return null;
  }
  // Ensure founder email is persisted with role='admin' in profiles
  if ((user.email || '').trim().toLowerCase() === ADMIN_EMAIL) {
    const supabase = getSupabaseAdmin();
    await supabase?.from('profiles').update({ role: 'admin' }).eq('id', user.id);
  }
  return user;
}

export async function handleAdminOverview(req, res) {
  const admin = await requireAdmin(req, res);
  if (!admin) return;

  const supabase = getSupabaseAdmin();
  if (!supabase) return res.status(503).json({ error: 'Supabase admin not configured.' });

  const now = new Date().toISOString();

  const [
    profilesRes,
    subsRes,
    sessionsRes,
  ] = await Promise.all([
    supabase
      .from('profiles')
      .select('id, first_name, role, target_exam, target_score, streak, total_answered, total_correct, created_at')
      .order('created_at', { ascending: false })
      .limit(50),
    supabase
      .from('subscriptions')
      .select('id, user_id, plan, status, amount_ngn, paystack_reference, starts_at, expires_at, created_at')
      .order('created_at', { ascending: false })
      .limit(50),
    supabase.from('quiz_sessions').select('id', { count: 'exact', head: true }),
  ]);

  // Paginate past PostgREST's default 1,000-row limit so Admin shows true question bank counts
  const allQuestions = [];
  const pageSize = 1000;
  for (let from = 0; from < 20000; from += pageSize) {
    const { data: chunk } = await supabase
      .from('questions')
      .select('exam, subject')
      .range(from, from + pageSize - 1);
    if (!chunk?.length) break;
    allQuestions.push(...chunk);
    if (chunk.length < pageSize) break;
  }

  const students = profilesRes.data || [];
  const subs = subsRes.data || [];
  const activeSubByUser = new Map();
  let totalRevenueNgn = 0;

  for (const s of subs) {
    if (s.status === 'active' && (!s.expires_at || s.expires_at > now)) {
      activeSubByUser.set(s.user_id, s);
    }
    if (s.paystack_reference && !s.paystack_reference.startsWith('ADMIN_')) {
      totalRevenueNgn += Number(s.amount_ngn) || 0;
    }
  }

  const coverageMap = {};
  for (const q of allQuestions) {
    const key = `${q.exam.toUpperCase()} · ${q.subject}`;
    coverageMap[key] = (coverageMap[key] || 0) + 1;
  }

  const questionBreakdown = Object.entries(coverageMap)
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count);

  return res.json({
    ok: true,
    kpis: {
      totalStudents: students.length,
      activePro: activeSubByUser.size,
      totalRevenueNgn,
      totalQuestions: allQuestions.length,
      totalSessions: sessionsRes.count || 0,
    },
    students: students.map((st) => {
      const sub = activeSubByUser.get(st.id) || null;
      const accuracy = st.total_answered > 0 ? Math.round((st.total_correct / st.total_answered) * 100) : 0;
      return { ...st, accuracy, activeSub: sub };
    }),
    payments: subs,
    questionBreakdown,
  });
}

export async function handleAdminGrantPro(req, res) {
  const admin = await requireAdmin(req, res);
  if (!admin) return;

  const { userId, plan = 'monthly', days = 30 } = req.body || {};
  if (!userId) return res.status(400).json({ error: 'Missing userId.' });

  const supabase = getSupabaseAdmin();
  const expiresAt = new Date(Date.now() + Number(days || 30) * 86400 * 1000).toISOString();
  const { data, error } = await supabase
    .from('subscriptions')
    .insert({
      user_id: userId,
      plan,
      status: 'active',
      paystack_reference: `ADMIN_GRANT_${Date.now()}`,
      amount_ngn: 0,
      expires_at: expiresAt,
    })
    .select()
    .single();

  if (error) return res.status(500).json({ error: error.message });
  return res.json({ ok: true, subscription: data });
}

export async function handleAdminRevokePro(req, res) {
  const admin = await requireAdmin(req, res);
  if (!admin) return;

  const { subscriptionId } = req.body || {};
  if (!subscriptionId) return res.status(400).json({ error: 'Missing subscriptionId.' });

  const supabase = getSupabaseAdmin();
  const { error } = await supabase
    .from('subscriptions')
    .update({ status: 'cancelled' })
    .eq('id', subscriptionId);

  if (error) return res.status(500).json({ error: error.message });
  return res.json({ ok: true });
}
