import crypto from 'crypto';
import { getSupabaseAdmin } from '../services/supabaseService.js';

export const PLAN_CATALOG = {
  monthly: { name: 'Monthly Pass', amountNgn: 2000, durationDays: 30 },
  season: { name: 'Exam Season Pass', amountNgn: 6000, durationDays: 120 },
};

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
  if (process.env.APP_BASE_URL && ALLOWED_ORIGINS.has(process.env.APP_BASE_URL.trim())) {
    return process.env.APP_BASE_URL.trim();
  }
  return 'https://passmark-ng.vercel.app';
}

function safeHexEquals(a, b) {
  try {
    const bufA = Buffer.from(String(a || ''), 'hex');
    const bufB = Buffer.from(String(b || ''), 'hex');
    if (bufA.length === 0 || bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  } catch {
    return false;
  }
}

async function resolveUserId(supabase, userId, email) {
  if (userId) {
    // Confirm the user actually exists
    try {
      const { data } = await supabase.auth.admin.getUserById(userId);
      if (data?.user?.id) return data.user.id;
    } catch {
      // fall through to email lookup
    }
  }
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail) return null;
  try {
    let page = 1;
    while (page <= 10) {
      const { data } = await supabase.auth.admin.listUsers({ page, perPage: 200 });
      const users = data?.users || [];
      const match = users.find((u) => String(u.email || '').trim().toLowerCase() === cleanEmail);
      if (match?.id) return match.id;
      if (users.length < 200) break;
      page += 1;
    }
    return null;
  } catch {
    return null;
  }
}

async function activateSubscriptionFromTx(supabase, tx, eventName = 'charge.success') {
  const reference = String(tx?.reference || '').trim();
  if (!reference) return { ok: false, reason: 'missing_reference' };

  const currency = String(tx?.currency || 'NGN').toUpperCase();
  const paidKobo = Number(tx?.amount) || 0;
  const planId = tx?.metadata?.plan_id || (reference.startsWith('PM_season_') ? 'season' : 'monthly');
  const plan = PLAN_CATALOG[planId];
  if (!plan) return { ok: false, reason: 'invalid_plan' };

  if (currency !== 'NGN' || paidKobo < plan.amountNgn * 100) {
    return { ok: false, reason: 'amount_mismatch' };
  }

  // Idempotency log
  const { error: dupError } = await supabase
    .from('paystack_events')
    .insert({ reference, event: eventName, payload: { event: eventName, data: tx } });

  if (dupError && dupError.code !== '23505') {
    return { ok: false, reason: 'event_log_error' };
  }

  // Already created subscription for this reference?
  const { data: existingSub } = await supabase
    .from('subscriptions')
    .select('id, plan, status, expires_at')
    .eq('paystack_reference', reference)
    .maybeSingle();

  if (existingSub) {
    return { ok: true, alreadyActive: true, subscription: existingSub };
  }

  const email = tx?.customer?.email || '';
  const userId = await resolveUserId(supabase, tx?.metadata?.user_id, email);
  if (!userId) {
    return { ok: false, reason: 'user_not_found' };
  }

  // Extend from current active expiry if renewing early
  let baseMs = Date.now();
  const { data: latestActive } = await supabase
    .from('subscriptions')
    .select('expires_at')
    .eq('user_id', userId)
    .eq('status', 'active')
    .order('expires_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (latestActive?.expires_at) {
    const expMs = new Date(latestActive.expires_at).getTime();
    if (expMs > baseMs) baseMs = expMs;
  }

  const expiresAt = new Date(baseMs + plan.durationDays * 86400 * 1000).toISOString();
  const { data: inserted, error: subErr } = await supabase
    .from('subscriptions')
    .insert({
      user_id: userId,
      plan: planId,
      status: 'active',
      paystack_customer_code: tx?.customer?.customer_code || null,
      paystack_reference: reference,
      amount_ngn: Math.round(paidKobo / 100),
      expires_at: expiresAt,
    })
    .select('id, plan, status, expires_at')
    .single();

  if (subErr) {
    if (subErr.code === '23505') {
      const { data: raceRow } = await supabase
        .from('subscriptions')
        .select('id, plan, status, expires_at')
        .eq('paystack_reference', reference)
        .maybeSingle();
      if (raceRow) return { ok: true, alreadyActive: true, subscription: raceRow };
    }
    return { ok: false, reason: 'subscription_insert_error' };
  }

  return { ok: true, subscription: inserted };
}

/**
 * POST /api/payments/initialize
 * Body: { planId, email, userId? }
 */
export async function handlePaystackInit(req, res) {
  const secretKey = process.env.PAYSTACK_SECRET_KEY?.trim();
  if (!secretKey) {
    return res.status(503).json({
      error: 'Paystack is not configured yet.',
    });
  }

  const { planId, email, userId } = req.body || {};
  const plan = PLAN_CATALOG[planId];
  if (!plan) return res.status(400).json({ error: 'Invalid plan selected.' });
  const cleanEmail = String(email || '').trim();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return res.status(400).json({ error: 'Please provide a valid email address.' });
  }

  const reference = `PM_${planId}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const callbackUrl = `${getBaseUrl(req)}/?payment_ref=${encodeURIComponent(reference)}`;
  try {
    const resp = await fetch('https://api.paystack.co/transaction/initialize', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secretKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: cleanEmail,
        amount: plan.amountNgn * 100,
        currency: 'NGN',
        reference,
        callback_url: callbackUrl,
        metadata: {
          plan_id: planId,
          user_id: userId || null,
          product: 'Passmark',
        },
      }),
    });
    const data = await resp.json();
    if (!resp.ok || !data?.status) {
      return res.status(502).json({ error: data?.message || 'Could not initialize Paystack checkout.' });
    }
    return res.json({
      ok: true,
      authorizationUrl: data.data.authorization_url,
      reference: data.data.reference,
    });
  } catch {
    return res.status(500).json({ error: 'Payment gateway unreachable. Please try again.' });
  }
}

/**
 * GET /api/payments/verify?reference=PM_...
 */
export async function handlePaystackVerify(req, res) {
  const secretKey = process.env.PAYSTACK_SECRET_KEY?.trim();
  if (!secretKey) return res.status(503).json({ error: 'Paystack not configured.' });

  const reference = String(req.query.reference || '').trim();
  if (!reference || !reference.startsWith('PM_')) {
    return res.status(400).json({ error: 'Invalid payment reference.' });
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) return res.status(503).json({ error: 'Supabase admin not configured.' });

  try {
    const resp = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
      headers: { Authorization: `Bearer ${secretKey}`, Accept: 'application/json' },
    });
    const payload = await resp.json();
    const tx = payload?.data;
    if (!resp.ok || !payload?.status || tx?.status !== 'success') {
      return res.status(402).json({ ok: false, error: 'Payment has not completed yet.' });
    }
    const result = await activateSubscriptionFromTx(supabase, tx, 'charge.success');
    if (!result.ok) {
      return res.status(400).json({ ok: false, error: 'Could not activate subscription. Please contact support with your receipt reference.' });
    }
    return res.json({ ok: true, subscription: result.subscription });
  } catch {
    return res.status(500).json({ ok: false, error: 'Could not verify payment right now.' });
  }
}

/**
 * POST /api/webhooks/paystack
 * Verifies x-paystack-signature using timingSafeEqual over rawBody.
 */
export async function handlePaystackWebhook(req, res) {
  const secretKey = process.env.PAYSTACK_SECRET_KEY?.trim();
  const webhookSecret = process.env.PAYSTACK_WEBHOOK_SECRET?.trim();
  if (!secretKey && !webhookSecret) return res.status(503).send('Paystack webhook not configured');

  const signature = req.headers['x-paystack-signature'];
  const rawBody = req.rawBody;
  if (!signature || !rawBody) {
    return res.status(401).send('Invalid signature');
  }

  const candidates = [webhookSecret, secretKey].filter(Boolean);
  const validSig = candidates.some((s) => {
    const computed = crypto.createHmac('sha512', s).update(rawBody).digest('hex');
    return safeHexEquals(computed, signature);
  });

  if (!validSig) {
    return res.status(401).send('Invalid signature');
  }

  const event = req.body?.event;
  const tx = req.body?.data || {};
  if (!tx.reference) return res.status(400).send('Missing reference');

  const supabase = getSupabaseAdmin();
  if (!supabase) return res.status(503).send('Supabase admin not configured');

  if (event === 'charge.success') {
    const result = await activateSubscriptionFromTx(supabase, tx, 'charge.success');
    if (!result.ok) {
      return res.status(500).send('Activation failed');
    }
  }

  return res.status(200).send('OK');
}
