import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { createClient } from '@supabase/supabase-js';
import { CURATED_QUESTIONS } from '../data/curatedQuestions.js';
import { CORE_TECH_QUESTIONS } from '../data/questionsCoreTech.js';
import { COMMERCIAL_CIVIC_QUESTIONS } from '../data/questionsCommercialCivic.js';
import { HUMANITIES_HOME_QUESTIONS } from '../data/questionsHumanitiesHome.js';
import { EXPANDED_3_QUESTIONS } from '../data/questionsExpanded3.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const url = process.env.SUPABASE_URL?.trim();
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
if (!url || !serviceKey) {
  console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env');
  process.exit(1);
}

const supabase = createClient(url, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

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

const rows = ALL_QUESTIONS.map((q) => ({
  id: String(q.id),
  source: 'curated',
  exam: String(q.exam || 'jamb').toLowerCase(),
  subject: String(q.subject || 'english').toLowerCase(),
  year: q.year ? Number(q.year) : null,
  topic: q.topic || null,
  type: q.type === 'theory' ? 'theory' : 'mcq',
  question: String(q.question || ''),
  options: q.options || null,
  hint: q.hint || null,
  explanation: q.explanation || null,
  correct_answer: q.correctAnswer || null,
  marking_scheme: q.markingScheme || null,
  sample_answer: q.sampleAnswer || null,
  max_marks: q.maxMarks ? Number(q.maxMarks) : 6,
}));

async function main() {
  const chunkSize = 100;
  let inserted = 0;
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    const { error } = await supabase.from('questions').upsert(chunk, { onConflict: 'id' });
    if (error) {
      console.error(`Failed batch ${i}-${i + chunk.length}:`, error.message);
      process.exit(1);
    }
    inserted += chunk.length;
    console.log(`Seeded ${inserted}/${rows.length} questions`);
  }
  console.log('DONE seeding public.questions');
}

main();
