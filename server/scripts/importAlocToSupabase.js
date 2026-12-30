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

if (!ALOC_API_KEY || !SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Missing ALOC_API_KEY, SUPABASE_URL, or SUPABASE_SERVICE_ROLE_KEY in .env');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const SUBJECT_MAP = [
  { passmark: 'english', aloc: 'english' },
  { passmark: 'mathematics', aloc: 'mathematics' },
  { passmark: 'economics', aloc: 'economics' },
  { passmark: 'financial-accounting', aloc: 'accounting' },
  { passmark: 'civic-education', aloc: 'civic-education' },
  { passmark: 'government', aloc: 'government' },
  { passmark: 'crs', aloc: 'crk' },
  { passmark: 'home-management', aloc: 'home-management' },
  { passmark: 'digital-technology', aloc: 'data-processing' },
  { passmark: 'biology', aloc: 'biology' },
  { passmark: 'chemistry', aloc: 'chemistry' },
  { passmark: 'physics', aloc: 'physics' },
  { passmark: 'literature', aloc: 'literature-in-english' },
];

const EXAMS = ['jamb', 'waec', 'neco'];
const TARGET_PER_BUCKET = Number(process.env.ALOC_TARGET_PER_BUCKET) || 100;
const PAGE_SIZE = 10;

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

function normalizeRow(item, exam, subject, fallbackIdx) {
  const opts = item.options || item.option || {};
  const A = cleanHtml(opts.A || opts.a || '');
  const B = cleanHtml(opts.B || opts.b || '');
  const C = cleanHtml(opts.C || opts.c || '');
  const D = cleanHtml(opts.D || opts.d || '');
  const text = cleanHtml(item.text || item.question || '');
  if (!text || !A || !B) return null;

  // Capture real comprehension passages (section >= 60 chars) & valid https diagram/graph images
  const rawSection = cleanHtml(item.section || '');
  const isMathMarkup = String(item.section || '').trim().startsWith('<math');
  const passageText = !isMathMarkup && (item.hasPassage || rawSection.length >= 160) && rawSection.length >= 60
    ? rawSection
    : null;
  const rawImg = String(item.imageUrl || '').trim();
  const imageUrl = rawImg.startsWith('https://') ? rawImg : null;

  // Skip ONLY orphaned questions that reference a passage/diagram that wasn't actually provided
  const rawTopicCheck = String(item.metadata?.topic || item.section || '').toLowerCase();
  const textLower = text.toLowerCase();
  const needsPassage =
    rawTopicCheck.includes('comprehension') ||
    /(the writer|the author|the passage|according to the|in the extract|from the story)/.test(textLower);
  const needsDiagram =
    /(diagram|figure above|figure below|table above|table below|map above|graph above|above shows|below shows)/.test(textLower);

  if (needsPassage && !passageText) return null;
  if (needsDiagram && !imageUrl) return null;
  if (item.hasPassage && !passageText) return null;

  const ans = String(item.correctAnswer || item.answer || 'A').trim().toUpperCase().slice(0, 1);
  if (!['A', 'B', 'C', 'D'].includes(ans)) return null;

  const yearNum = Number(item.year || item.examyear);
  const rawTopic = item.metadata?.topic || item.section || 'Past Question';
  const topic = cleanHtml(String(rawTopic)).replace(/-/g, ' ').slice(0, 80) || 'Past Question';
  const explanation =
    cleanHtml(item.solution || item.explanation || '') ||
    `The correct option is ${ans}.`;

  return {
    id: `aloc-${exam}-${subject}-${item.id || `${Date.now()}-${fallbackIdx}`}`,
    source: 'aloc',
    exam,
    subject,
    year: Number.isFinite(yearNum) && yearNum > 1970 && yearNum < 2035 ? yearNum : null,
    topic,
    type: 'mcq',
    question: text,
    options: { A, B, C: C || '-', D: D || '-' },
    hint: 'Read the question carefully and eliminate the two least likely options first.',
    explanation,
    correct_answer: ans,
    marking_scheme: null,
    sample_answer: null,
    max_marks: 1,
    passage_text: passageText,
    image_url: imageUrl,
  };
}

async function fetchBucket(exam, passmarkSubject, alocSubject) {
  const headers = { 'X-API-Key': ALOC_API_KEY, Accept: 'application/json' };
  const rows = [];
  const seenIds = new Set();
  const seenText = new Set();
  let cursor = null;
  const maxPages = Math.ceil(TARGET_PER_BUCKET / PAGE_SIZE);

  for (let page = 0; page < maxPages && rows.length < TARGET_PER_BUCKET; page++) {
    const url =
      `https://dev.aloc.com.ng/api/v1/questions?subject=${encodeURIComponent(alocSubject)}` +
      `&examType=${encodeURIComponent(exam)}&limit=${PAGE_SIZE}` +
      (cursor ? `&cursor=${encodeURIComponent(cursor)}` : '');

    let resp;
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12000);
      resp = await fetch(url, { headers, signal: controller.signal });
      clearTimeout(timeout);
    } catch (err) {
      console.warn(`  [warn] ${exam}/${passmarkSubject} p${page}: ${err.message}`);
      break;
    }

    if (resp.status === 429) {
      console.warn(`  [rate] ${exam}/${passmarkSubject} hit 429, sleeping 3s...`);
      await new Promise((r) => setTimeout(r, 3000));
      page--;
      continue;
    }
    if (!resp.ok) {
      console.warn(`  [skip] ${exam}/${passmarkSubject} HTTP ${resp.status}`);
      break;
    }

    const payload = await resp.json();
    const list = Array.isArray(payload?.data)
      ? payload.data
      : Array.isArray(payload?.questions)
        ? payload.questions
        : [];

    if (!list.length) break;

    for (let i = 0; i < list.length; i++) {
      const norm = normalizeRow(list[i], exam, passmarkSubject, rows.length + i);
      if (!norm) continue;
      const textKey = norm.question.toLowerCase().slice(0, 90);
      if (seenIds.has(norm.id) || seenText.has(textKey)) continue;
      seenIds.add(norm.id);
      seenText.add(textKey);
      rows.push(norm);
    }

    cursor = payload?.pagination?.nextCursor || null;
    if (!cursor || !payload?.pagination?.hasMore) break;
    await new Promise((r) => setTimeout(r, 150));
  }

  return rows;
}

async function main() {
  console.log(`Starting ALOC Station bulk import (target ${TARGET_PER_BUCKET}/bucket)...`);
  let totalImported = 0;

  for (const exam of EXAMS) {
    for (const { passmark, aloc } of SUBJECT_MAP) {
      const rows = await fetchBucket(exam, passmark, aloc);
      if (!rows.length) {
        console.log(`- ${exam.padEnd(4)} ${passmark.padEnd(22)} 0 fetched`);
        continue;
      }

      for (let i = 0; i < rows.length; i += 50) {
        const chunk = rows.slice(i, i + 50);
        const { error } = await supabase.from('questions').upsert(chunk, { onConflict: 'id' });
        if (error) {
          console.error(`  [err] ${exam}/${passmark}: ${error.message}`);
          break;
        }
      }

      totalImported += rows.length;
      console.log(`+ ${exam.padEnd(4)} ${passmark.padEnd(22)} ${rows.length} upserted`);
    }
  }

  console.log(`DONE! Total ALOC rows upserted: ${totalImported}`);
}

main();
