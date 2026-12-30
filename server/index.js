import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { CURATED_QUESTIONS } from './data/curatedQuestions.js';
import { CORE_TECH_QUESTIONS } from './data/questionsCoreTech.js';
import { COMMERCIAL_CIVIC_QUESTIONS } from './data/questionsCommercialCivic.js';
import { HUMANITIES_HOME_QUESTIONS } from './data/questionsHumanitiesHome.js';
import { EXPANDED_3_QUESTIONS } from './data/questionsExpanded3.js';
import { evaluateSession } from './services/gradingService.js';
import { fetchAlocQuestions } from './services/alocService.js';
import { explainQuestionWithTutor, gradeTheoryAnswer, coachStudyAssistant, adviseParentWithAI } from './services/tutorService.js';
import { loadCloudState, saveCloudState } from './services/cloudSyncService.js';
import { getActiveSubscription, getAuthUser, getSupabaseAdmin } from './services/supabaseService.js';
import { handlePaystackInit, handlePaystackVerify, handlePaystackWebhook } from './routes/paystackRoutes.js';
import {
  handleAdminGrantPro,
  handleAdminOverview,
  handleAdminRevokePro,
  isUserAdmin,
} from './routes/adminRoutes.js';
import {
  handleCreateParentLink,
  handleGetParentReport,
  handleRevokeParentLink,
} from './routes/parentRoutes.js';
import {
  handleConsumeUsage,
  handleGetUsageToday,
} from './routes/usageRoutes.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load .env from project root (and fallback to parent portfolio .env if present)
dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const CATALOG_SUBJECTS = [
  { slug: 'english', name: 'English Language', track: 'Core', icon: '📖', exams: ['jamb', 'waec', 'neco'] },
  { slug: 'mathematics', name: 'Mathematics', track: 'Core', icon: '📐', exams: ['jamb', 'waec', 'neco'] },
  { slug: 'civic-education', name: 'Civic Education', track: 'Core', icon: '🏛️', exams: ['waec', 'neco'] },
  { slug: 'digital-technology', name: 'Digital Technology', track: 'Tech', icon: '💻', exams: ['jamb', 'waec', 'neco'] },
  { slug: 'economics', name: 'Economics', track: 'Commercial', icon: '📊', exams: ['jamb', 'waec', 'neco'] },
  { slug: 'financial-accounting', name: 'Financial Accounting', track: 'Commercial', icon: '🧾', exams: ['jamb', 'waec', 'neco'] },
  { slug: 'government', name: 'Government', track: 'Humanities', icon: '⚖️', exams: ['jamb', 'waec', 'neco'] },
  { slug: 'crs', name: 'CRS', track: 'Humanities', icon: '✝️', exams: ['jamb', 'waec', 'neco'] },
  { slug: 'home-management', name: 'Home Management', track: 'Vocational', icon: '🏡', exams: ['waec', 'neco'] },
];

// Merge all curated question banks, deduplicated by id
const ALL_QUESTIONS = Array.from(
  new Map(
    [
      ...CORE_TECH_QUESTIONS,
      ...COMMERCIAL_CIVIC_QUESTIONS,
      ...HUMANITIES_HOME_QUESTIONS,
      ...EXPANDED_3_QUESTIONS,
      ...CURATED_QUESTIONS,
    ].map((q) => [q.id, q])
  ).values()
);

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(
  express.json({
    limit: '64kb',
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    },
  })
);

// Lightweight per-IP rate limiter for AI endpoints (replace with Upstash Redis in multi-region prod)
const aiRateMap = new Map();
function aiRateLimit(req, res, next) {
  const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket?.remoteAddress || 'local';
  const now = Date.now();
  const windowMs = 60_000;
  const maxPerMin = 20;
  const entry = aiRateMap.get(ip) || { count: 0, start: now };
  if (now - entry.start > windowMs) {
    entry.count = 1;
    entry.start = now;
  } else {
    entry.count += 1;
  }
  aiRateMap.set(ip, entry);
  if (entry.count > maxPerMin) {
    return res.status(429).json({ error: 'Too many tutor requests. Please wait a minute and try again.' });
  }
  next();
}

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    openaiConfigured: Boolean(process.env.OPENAI_API_KEY?.trim()),
    alocConfigured: Boolean(process.env.ALOC_API_KEY?.trim()),
    cloudSyncEnabled: Boolean(process.env.BLOB_READ_WRITE_TOKEN?.trim()),
    supabaseConfigured: Boolean(process.env.SUPABASE_URL?.trim() && process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()),
    paystackConfigured: Boolean(process.env.PAYSTACK_SECRET_KEY?.trim()),
    curatedCount: ALL_QUESTIONS.length,
  });
});

app.get('/api/me/entitlement', async (req, res) => {
  const user = await getAuthUser(req);
  if (!user) return res.json({ authenticated: false, isPro: false, isAdmin: false, subscription: null });
  const [sub, admin] = await Promise.all([getActiveSubscription(user.id), isUserAdmin(user)]);
  return res.json({
    authenticated: true,
    userId: user.id,
    email: user.email,
    isPro: Boolean(sub),
    isAdmin: admin,
    subscription: sub,
  });
});

app.get('/api/admin/overview', handleAdminOverview);
app.post('/api/admin/grant-pro', handleAdminGrantPro);
app.post('/api/admin/revoke-pro', handleAdminRevokePro);

app.post('/api/payments/initialize', handlePaystackInit);
app.get('/api/payments/verify', handlePaystackVerify);
app.post('/api/webhooks/paystack', handlePaystackWebhook);

app.post('/api/parent/link', handleCreateParentLink);
app.post('/api/parent/link/revoke', handleRevokeParentLink);
app.get('/api/parent/report', handleGetParentReport);

app.get('/api/usage/today', handleGetUsageToday);
app.post('/api/usage/consume', handleConsumeUsage);

app.get('/api/sync', async (_req, res) => {
  const result = await loadCloudState();
  res.json({ ok: true, ...result });
});

app.post('/api/sync/progress', async (req, res) => {
  const { progress } = req.body || {};
  if (!progress) return res.status(400).json({ error: 'Missing progress' });
  const result = await saveCloudState({ progress });
  res.json({ ok: true, ...result });
});

app.post('/api/sync/calendar', async (req, res) => {
  const { calendar } = req.body || {};
  if (!calendar) return res.status(400).json({ error: 'Missing calendar' });
  const result = await saveCloudState({ calendar });
  res.json({ ok: true, ...result });
});

app.post('/api/sync/reset', async (_req, res) => {
  const fresh = {
    dailyGoal: 10,
    streak: 0,
    lastActiveDate: null,
    todayCount: 0,
    totalAnswered: 0,
    totalCorrect: 0,
    missedQuestions: [],
    sessions: [],
  };
  const result = await saveCloudState({ progress: fresh });
  res.json({ ok: true, progress: fresh, ...result });
});

app.get('/api/subjects', (_req, res) => {
  const counts = {};
  for (const q of ALL_QUESTIONS) {
    const key = `${q.exam}:${q.subject}`;
    counts[key] = (counts[key] || 0) + 1;
  }
  res.json({ subjects: CATALOG_SUBJECTS, counts });
});

app.get('/api/questions', async (req, res) => {
  const exam = String(req.query.exam || 'jamb').toLowerCase();
  const subject = String(req.query.subject || 'english').toLowerCase();
  const type = String(req.query.type || 'all').toLowerCase(); // 'all' | 'mcq' | 'theory'
  const limit = Math.min(60, Math.max(1, Number(req.query.limit) || 20));

  const shuffle = (arr) => {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };

  // 1. Primary source: Supabase public.questions (curated + cached ALOC Station bank)
  let dbQuestions = [];
  const supabase = getSupabaseAdmin();
  if (supabase) {
    try {
      let query = supabase
        .from('questions')
        .select('id, source, exam, subject, year, topic, type, question, options, hint, explanation, correct_answer, marking_scheme, sample_answer, max_marks, passage_text, image_url')
        .eq('exam', exam)
        .eq('subject', subject);
      if (type !== 'all') query = query.eq('type', type);
      const { data, error } = await query.limit(250);
      if (!error && Array.isArray(data) && data.length > 0) {
        dbQuestions = shuffle(
          data.map((row) => ({
            id: row.id,
            source: row.source || 'curated',
            exam: row.exam,
            subject: row.subject,
            year: row.year ? String(row.year) : 'Past',
            topic: row.topic || 'Past Question',
            type: row.type || 'mcq',
            question: row.question,
            options: row.options || {},
            hint: row.hint || 'Read the question carefully and eliminate the two least likely options first.',
            explanation: row.explanation || `The correct option is ${row.correct_answer || 'A'}.`,
            correctAnswer: row.correct_answer || 'A',
            markingScheme: row.marking_scheme || null,
            sampleAnswer: row.sample_answer || null,
            maxMarks: row.max_marks || 6,
            passageText: row.passage_text || null,
            imageUrl: row.image_url || null,
          }))
        );
      }

      // Supplement with same-subject MCQs from other exams if this exact exam bucket is still short
      if (dbQuestions.length < limit && type !== 'theory') {
        const { data: extra } = await supabase
          .from('questions')
          .select('id, source, exam, subject, year, topic, type, question, options, hint, explanation, correct_answer, max_marks, passage_text, image_url')
          .eq('subject', subject)
          .neq('exam', exam)
          .eq('type', 'mcq')
          .limit(120);
        if (Array.isArray(extra) && extra.length > 0) {
          dbQuestions = [
            ...dbQuestions,
            ...shuffle(
              extra.map((row) => ({
                id: row.id,
                source: row.source || 'curated',
                exam: row.exam,
                subject: row.subject,
                year: row.year ? String(row.year) : 'Past',
                topic: row.topic || 'Past Question',
                type: 'mcq',
                question: row.question,
                options: row.options || {},
                hint: row.hint || 'Read the question carefully and eliminate the two least likely options first.',
                explanation: row.explanation || `The correct option is ${row.correct_answer || 'A'}.`,
                correctAnswer: row.correct_answer || 'A',
                maxMarks: row.max_marks || 1,
                passageText: row.passage_text || null,
                imageUrl: row.image_url || null,
              }))
            ),
          ];
        }
      }
    } catch {
      // fall through to local curated + live ALOC fallback
    }
  }

  // 2. Fallback: in-memory curated bank
  let curated = ALL_QUESTIONS.filter(
    (q) => q.exam === exam && q.subject === subject && (type === 'all' || q.type === type)
  );
  if (dbQuestions.length + curated.length < limit && type !== 'theory') {
    const extraSameSubject = ALL_QUESTIONS.filter(
      (q) => q.subject === subject && q.exam !== exam && q.type === 'mcq'
    );
    curated = [...curated, ...shuffle(extraSameSubject)];
  }

  // 3. Live ALOC fallback only if DB + curated still don't cover requested limit
  let liveAloc = [];
  if (type !== 'theory' && dbQuestions.length + curated.length < limit) {
    liveAloc = await fetchAlocQuestions({ exam, subject, limit });
  }

  // Deduplicate by normalized question text
  const seenText = new Set();
  const combined = [];
  for (const q of [...dbQuestions, ...liveAloc, ...shuffle(curated)]) {
    const key = String(q.question || '').trim().toLowerCase().slice(0, 80);
    if (!key || seenText.has(key)) continue;
    seenText.add(key);
    combined.push(q);
    if (combined.length >= limit) break;
  }

  res.json({
    exam,
    subject,
    total: combined.length,
    liveSourceUsed: dbQuestions.some((q) => q.source === 'aloc') || liveAloc.length > 0,
    questions: combined,
  });
});

app.post('/api/grade-session', (req, res) => {
  const { exam, correctCount, totalCount } = req.body || {};
  const result = evaluateSession({
    exam: String(exam || 'jamb').toLowerCase(),
    correctCount: Number(correctCount) || 0,
    totalCount: Number(totalCount) || 1,
  });
  res.json(result);
});

app.post('/api/tutor/explain', aiRateLimit, async (req, res) => {
  const { question, selectedAnswer, followUpMessage } = req.body || {};
  if (!question) {
    return res.status(400).json({ error: 'Missing question payload' });
  }
  const result = await explainQuestionWithTutor({ question, selectedAnswer, followUpMessage });

  // Cache worked OpenAI explanation back to Supabase for ALOC stub questions (non-blocking)
  if (!followUpMessage && question.id && result?.reply && result.reply.length > 40) {
    const existing = String(question.explanation || '').trim();
    const isStub = !existing || /^The correct option is [A-D]\.?$/i.test(existing);
    if (isStub) {
      const supabase = getSupabaseAdmin();
      if (supabase) {
        const cachedText = result.tip ? `${result.reply}\n\n${result.tip}` : result.reply;
        supabase
          .from('questions')
          .update({ explanation: cachedText })
          .eq('id', String(question.id))
          .then(() => {});
      }
    }
  }

  res.json(result);
});

app.post('/api/tutor/grade-theory', aiRateLimit, async (req, res) => {
  const { question, studentAnswer } = req.body || {};
  if (!question) {
    return res.status(400).json({ error: 'Missing question payload' });
  }
  const result = await gradeTheoryAnswer({ question, studentAnswer });
  res.json(result);
});

app.post('/api/assistant/coach', aiRateLimit, async (req, res) => {
  const { progressSummary, userMessage, mode } = req.body || {};
  const result = await coachStudyAssistant({ progressSummary, userMessage, mode });
  res.json(result);
});

app.post('/api/parent/advisor', aiRateLimit, async (req, res) => {
  const { progressSummary, parentMessage, history } = req.body || {};
  const result = await adviseParentWithAI({ progressSummary, parentMessage, history });
  res.json(result);
});

app.post('/api/parent/verify', (req, res) => {
  const pin = String(req.body?.pin || '').trim();
  const expected = String(process.env.PARENT_PIN || '2026').trim();
  res.json({ ok: pin === expected });
});

// Serve built React app in production
const distPath = path.resolve(__dirname, '../dist');
app.use(express.static(distPath));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api')) return next();
  res.sendFile(path.join(distPath, 'index.html'), (err) => {
    if (err) res.status(404).send('Run npm run build first.');
  });
});

if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`Passmark API running on http://localhost:${PORT} (${ALL_QUESTIONS.length} curated questions loaded)`);
  });
}

export default app;
