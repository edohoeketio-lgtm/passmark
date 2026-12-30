import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { createClient } from '@supabase/supabase-js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const ALOC_API_KEY = process.env.ALOC_API_KEY?.trim();
const SUPABASE_URL = process.env.SUPABASE_URL?.trim();
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function cleanHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/<sup>(.*?)<\/sup>/gi, '^($1)')
    .replace(/<sub>(.*?)<\/sub>/gi, '_($1)')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

const TARGETS = [
  { exam: 'jamb', passmark: 'english', aloc: 'english', pages: 12 },
  { exam: 'jamb', passmark: 'mathematics', aloc: 'mathematics', pages: 10 },
  { exam: 'jamb', passmark: 'physics', aloc: 'physics', pages: 8 },
  { exam: 'jamb', passmark: 'chemistry', aloc: 'chemistry', pages: 8 },
  { exam: 'jamb', passmark: 'biology', aloc: 'biology', pages: 8 },
  { exam: 'jamb', passmark: 'economics', aloc: 'economics', pages: 8 },
  { exam: 'jamb', passmark: 'financial-accounting', aloc: 'accounting', pages: 8 },
];

async function imageReachable(url) {
  try {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 4000);
    const r = await fetch(url, { method: 'HEAD', signal: controller.signal });
    clearTimeout(t);
    return r.ok;
  } catch {
    return false;
  }
}

async function main() {
  const headers = { 'X-API-Key': ALOC_API_KEY, Accept: 'application/json' };
  let passageCount = 0;
  let imageCount = 0;

  for (const target of TARGETS) {
    let cursor = null;
    const batch = [];

    for (let p = 0; p < target.pages; p++) {
      const url =
        `https://dev.aloc.com.ng/api/v1/questions?subject=${encodeURIComponent(target.aloc)}` +
        `&examType=${encodeURIComponent(target.exam)}&limit=10` +
        (cursor ? `&cursor=${encodeURIComponent(cursor)}` : '');
      const resp = await fetch(url, { headers });
      if (!resp.ok) break;
      const payload = await resp.json();
      const rows = Array.isArray(payload?.data) ? payload.data : [];
      if (!rows.length) break;

      for (const item of rows) {
        const rawSection = cleanHtml(item.section || '');
        const isMathMarkup = String(item.section || '').trim().startsWith('<math');
        const passageText = !isMathMarkup && (item.hasPassage || rawSection.length >= 160) && rawSection.length >= 60 ? rawSection : null;
        const rawImg = String(item.imageUrl || '').trim();
        const hasHttpsImg = rawImg.startsWith('https://');
        if (!passageText && !hasHttpsImg) continue;

        let verifiedImg = null;
        if (hasHttpsImg) {
          const ok = await imageReachable(rawImg);
          if (ok) verifiedImg = rawImg;
        }
        if (!passageText && !verifiedImg) continue;

        const opts = item.options || item.option || {};
        const A = cleanHtml(opts.A || opts.a || '');
        const B = cleanHtml(opts.B || opts.b || '');
        const C = cleanHtml(opts.C || opts.c || '');
        const D = cleanHtml(opts.D || opts.d || '');
        const text = cleanHtml(item.text || item.question || '');
        const ans = String(item.correctAnswer || item.answer || 'A').trim().toUpperCase().slice(0, 1);
        if (!text || !A || !B || !['A', 'B', 'C', 'D'].includes(ans)) continue;

        const yearNum = Number(item.year || item.examyear);
        const rawTopic = item.metadata?.topic || (passageText ? 'comprehension' : 'diagram');
        batch.push({
          id: `aloc-${target.exam}-${target.passmark}-${item.id}`,
          source: 'aloc',
          exam: target.exam,
          subject: target.passmark,
          year: Number.isFinite(yearNum) && yearNum > 1970 && yearNum < 2035 ? yearNum : null,
          topic: cleanHtml(String(rawTopic)).replace(/-/g, ' ').slice(0, 80),
          type: 'mcq',
          question: text,
          options: { A, B, C: C || '-', D: D || '-' },
          hint: passageText
            ? 'Re-read the key sentence in the passage above before choosing.'
            : 'Inspect the diagram or table carefully and eliminate clearly wrong options.',
          explanation: cleanHtml(item.solution || item.explanation || '') || `The correct option is ${ans}.`,
          correct_answer: ans,
          max_marks: 1,
          passage_text: passageText,
          image_url: verifiedImg,
        });
        if (passageText) passageCount++;
        if (verifiedImg) imageCount++;
      }

      cursor = payload?.pagination?.nextCursor || null;
      if (!cursor || !payload?.pagination?.hasMore) break;
    }

    if (batch.length) {
      for (let i = 0; i < batch.length; i += 50) {
        await supabase.from('questions').upsert(batch.slice(i, i + 50), { onConflict: 'id' });
      }
      console.log(`+ ${target.exam}/${target.passmark}: ${batch.length} rich passage/image Qs upserted`);
    } else {
      console.log(`- ${target.exam}/${target.passmark}: 0 rich Qs found in scan`);
    }
  }

  console.log(`DONE! Rich passages: ${passageCount} | Verified images: ${imageCount}`);
}

main();
