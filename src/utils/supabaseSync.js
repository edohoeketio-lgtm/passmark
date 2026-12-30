import { supabase } from './supabaseClient.js';

export async function fetchSupabaseProfile(userId) {
  if (!supabase || !userId) return null;
  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('first_name, target_exam, target_score, exam_year, daily_goal, streak, last_active_date, total_answered, total_correct')
      .eq('id', userId)
      .maybeSingle();
    if (error || !data) return null;
    return data;
  } catch {
    return null;
  }
}

export async function syncProfileStats(userId, progress, profile) {
  if (!supabase || !userId) return;
  try {
    const payload = {
      id: userId,
      streak: Number(progress?.streak) || 0,
      daily_goal: Number(progress?.dailyGoal) || 10,
      last_active_date: progress?.lastActiveDate || null,
      total_answered: Number(progress?.totalAnswered) || 0,
      total_correct: Number(progress?.totalCorrect) || 0,
      updated_at: new Date().toISOString(),
    };
    if (profile?.firstName) payload.first_name = profile.firstName;
    if (profile?.targetExam) payload.target_exam = profile.targetExam;
    if (profile?.targetScore) payload.target_score = Number(profile.targetScore);
    if (profile?.examYear) payload.exam_year = String(profile.examYear);

    await supabase.from('profiles').upsert(payload, { onConflict: 'id' });
  } catch {
    // non-blocking sync
  }
}

export async function recordSupabaseSession(userId, sessionSummary) {
  if (!supabase || !userId || !sessionSummary) return;
  try {
    await supabase.from('quiz_sessions').insert({
      user_id: userId,
      exam: String(sessionSummary.exam || 'jamb').toLowerCase(),
      subject: String(sessionSummary.subject || 'english'),
      mode: String(sessionSummary.mode || 'practice'),
      correct_count: Number(sessionSummary.correctCount) || 0,
      total_count: Number(sessionSummary.totalCount) || 0,
      percentage: Number(sessionSummary.percentage) || 0,
      projected_score: sessionSummary.projectedScore ? Number(sessionSummary.projectedScore) : null,
      grade: sessionSummary.grade || null,
      passed_for_uni: Boolean(sessionSummary.passedForUni),
    });
  } catch {
    // non-blocking sync
  }
}
