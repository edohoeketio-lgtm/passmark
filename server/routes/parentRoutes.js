import crypto from 'crypto';
import { getActiveSubscription, getAuthUser, getSupabaseAdmin } from '../services/supabaseService.js';

function generateInviteCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  let out = '';
  for (let i = 0; i < 8; i++) {
    out += chars[bytes[i] % chars.length];
    if (i === 3) out += '-';
  }
  return out;
}

const ALLOWED_ORIGINS = new Set([
  'https://passmark-ng.vercel.app',
  'https://usepassmark.vercel.app',
  'http://localhost:5173',
  'http://localhost:3001',
]);

function getBaseUrl(req) {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  const proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
  const candidate = `${proto}://${host}`;
  if (ALLOWED_ORIGINS.has(candidate)) return candidate;
  return 'https://passmark-ng.vercel.app';
}

/**
 * POST /api/parent/link
 * Authenticated student: returns existing invite_code or creates a new one.
 */
export async function handleCreateParentLink(req, res) {
  const user = await getAuthUser(req);
  if (!user) return res.status(401).json({ error: 'Please sign in first to generate a parent link.' });

  const supabase = getSupabaseAdmin();
  if (!supabase) return res.status(503).json({ error: 'Supabase admin not configured.' });

  const { data: existing } = await supabase
    .from('guardian_links')
    .select('invite_code, created_at')
    .eq('student_id', user.id)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  let code = existing?.invite_code;
  if (!code) {
    code = generateInviteCode();
    const { error: insErr } = await supabase.from('guardian_links').insert({
      student_id: user.id,
      invite_code: code,
    });
    if (insErr) {
      return res.status(500).json({ error: 'Could not create parent link. Please try again.' });
    }
  }

  return res.json({
    ok: true,
    code,
    shareUrl: `${getBaseUrl(req)}/?parent=${encodeURIComponent(code)}`,
  });
}

/**
 * POST /api/parent/link/revoke
 * Authenticated student: deletes all active parent invite links.
 */
export async function handleRevokeParentLink(req, res) {
  const user = await getAuthUser(req);
  if (!user) return res.status(401).json({ error: 'Please sign in first.' });

  const supabase = getSupabaseAdmin();
  if (!supabase) return res.status(503).json({ error: 'Supabase admin not configured.' });

  await supabase.from('guardian_links').delete().eq('student_id', user.id);
  return res.json({ ok: true });
}

/**
 * GET /api/parent/report?code=XXXX-XXXX
 * Public read-only report gated by the student's private invite code.
 * Never returns email, password, or active test questions.
 */
export async function handleGetParentReport(req, res) {
  const code = String(req.query.code || '').trim().toUpperCase();
  if (!code || code.length < 6) {
    return res.status(400).json({ error: 'Invalid parent link code.' });
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) return res.status(503).json({ error: 'Supabase admin not configured.' });

  const { data: link, error: linkErr } = await supabase
    .from('guardian_links')
    .select('id, student_id, verified_at')
    .eq('invite_code', code)
    .maybeSingle();

  if (linkErr || !link) {
    return res.status(404).json({ error: 'This parent link is invalid or has been revoked.' });
  }

  // Mark verified on first parent open (non-blocking)
  if (!link.verified_at) {
    supabase
      .from('guardian_links')
      .update({ verified_at: new Date().toISOString() })
      .eq('id', link.id)
      .then(() => {});
  }

  const [{ data: profile }, { data: sessions }, activeSub] = await Promise.all([
    supabase
      .from('profiles')
      .select('id, first_name, target_exam, target_score, exam_year, daily_goal, streak, total_answered, total_correct')
      .eq('id', link.student_id)
      .maybeSingle(),
    supabase
      .from('quiz_sessions')
      .select('exam, subject, mode, correct_count, total_count, percentage, projected_score, grade, passed_for_uni, created_at')
      .eq('user_id', link.student_id)
      .order('created_at', { ascending: false })
      .limit(8),
    getActiveSubscription(link.student_id),
  ]);

  const totalAnswered = Number(profile?.total_answered) || 0;
  const totalCorrect = Number(profile?.total_correct) || 0;
  const accuracy = totalAnswered > 0 ? Math.round((totalCorrect / totalAnswered) * 100) : 0;

  return res.json({
    ok: true,
    student: {
      id: link.student_id,
      firstName: profile?.first_name || 'Your Student',
      targetExam: String(profile?.target_exam || 'jamb').toUpperCase(),
      targetScore: Number(profile?.target_score) || 250,
      examYear: profile?.exam_year || '2027',
      streak: Number(profile?.streak) || 0,
      dailyGoal: Number(profile?.daily_goal) || 10,
      totalAnswered,
      totalCorrect,
      accuracy,
    },
    isPro: Boolean(activeSub),
    recentSessions: (sessions || []).map((s) => ({
      exam: String(s.exam || 'jamb').toUpperCase(),
      subject: String(s.subject || 'english'),
      percentage: Number(s.percentage) || 0,
      projectedScore: s.projected_score,
      grade: s.grade,
      passedForUni: Boolean(s.passed_for_uni),
      createdAt: s.created_at,
    })),
  });
}
