import crypto from 'crypto';
import { getSupabaseAdmin } from '../services/supabaseService.js';

export const PLAN_CATALOG = {
  monthly: { name: 'Monthly Pass', amountNgn: 2000, durationDays: 30 },
  season: { name: 'Exam Season Pass', amountNgn: 6000, durationDays: 120 },
};

function getBaseUrl(req) {
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'passmark-ng.vercel.app';
  const proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
  return `${proto}://${host}`;
}

async function resolveUserId(supabase, userId, email) {
  if (userId) return userId;
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail) return null;
  try {
    const { data } = await supabase.auth.admin.listUsers({ page: 1, perPage: 200 });
    const match = (data?.users || []).find((u) => String(u.email || '').trim().toLowerCase() === cleanEmail);
    return match?.id || null;
  } catch {
    return null;
  }
}

async function activateSubscriptionFromTx(supabase, tx, eventName = 'charge.success') {
  const reference = String(tx?.reference || '').trim();
  if (!reference) return { ok: false, reason: 'missing_reference' };

  // Idempotency log
  const { error: dupError } = await supabase
    .from('paystack_events')
    .insert({ reference, event: eventName, payload: { event: eventName, data: tx } });

  const alreadyProcessed = dupError?.code === '23505';
  if (dupError && !alreadyProcessed) {
    return { ok: false, reason: 'event_log_error' };
  }

  const planId = tx?.metadata?.plan_id || (reference.startsWith('PM_season_') ? 'season' : 'monthly');
  const plan = PLAN_CATALOG[planId] || PLAN_CATALOG.monthly;
  const email = tx?.customer?.email || '';
  const userId = await resolveUserId(supabase, tx?.metadata?.user_id, email);

  if (!userId) {
    return { ok: false, reason: 'user_not_found', email };
  }

  // Avoid duplicate subscription rows for same reference
  const { data: existingSub } = await supabase
    .from('subscriptions')
    .select('id, plan, status, expires_at')
    .eq('paystack_reference', reference)
    .maybeSingle();

  if (existingSub) {
    return { ok: true, alreadyActive: true, subscription: existingSub, userId };
  }

  const expiresAt = new Date(Date.now() + plan.durationDays * 86400 * 1000).toISOString();
  const { data: inserted, error: subErr } = await supabase
    .from('subscriptions')
    .insert({
      user_id: userId,
      plan: planId,
      status: 'active',
      paystack_customer_code: tx?.customer?.customer_code || null,
      paystack_reference: reference,
      amount_ngn: Math.round((Number(tx?.amount) || 0) / 100),
      expires_at: expiresAt,
    })
    .select('id, plan, status, expires_at')
    .single();

  if (subErr) {
    return { ok: false, reason: 'subscription_insert_error', error: subErr.message };
  }

  return { ok: true, subscription: inserted, userId };
}

/**
 * POST /api/payments/initialize
 * Body: { planId, email, userId? }
 * Creates a Paystack transaction with callback_url + metadata.
 */
export async function handlePaystackInit(req, res) {
  const secretKey = process.env.PAYSTACK_SECRET_KEY?.trim();
  if (!secretKey) {
    return res.status(503).json({
      error: 'Paystack is not configured yet. Add PAYSTACK_SECRET_KEY to .env to enable live checkout.',
    });
  }

  const { planId, email, userId } = req.body || {};
  const plan = PLAN_CATALOG[planId];
  if (!plan) return res.status(400).json({ error: 'Invalid plan selected.' });
  if (!email || !String(email).includes('@')) {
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
        email: String(email).trim(),
        amount: plan.amountNgn * 100, // kobo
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
 * Directly verifies a completed Paystack transaction and unlocks Pro immediately,
 * even if the webhook delivery is delayed or not yet configured.
 */
export async function handlePaystackVerify(req, res) {
  const secretKey = process.env.PAYSTACK_SECRET_KEY?.trim();
  if (!secretKey) return res.status(503).json({ error: 'Paystack not configured.' });

  const reference = String(req.query.reference || '').trim();
  if (!reference) return res.status(400).json({ error: 'Missing payment reference.' });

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
      return res.status(400).json(result);
    }
    return res.json({ ok: true, subscription: result.subscription });
  } catch {
    return res.status(500).json({ ok: false, error: 'Could not verify payment right now.' });
  }
}

/**
 * POST /api/webhooks/paystack
 * Verifies x-paystack-signature (HMAC-SHA512 over rawBody), deduplicates via paystack_events,
 * and activates the user's subscription atomically.
 */
export async function handlePaystackWebhook(req, res) {
  const secretKey = process.env.PAYSTACK_SECRET_KEY?.trim();
  const webhookSecret = process.env.PAYSTACK_WEBHOOK_SECRET?.trim();
  if (!secretKey && !webhookSecret) return res.status(503).send('Paystack webhook not configured');

  const signature = req.headers['x-paystack-signature'];
  const rawBody = req.rawBody || Buffer.from(JSON.stringify(req.body || {}));
  const candidates = [secretKey, webhookSecret].filter(Boolean);
  const validSig =
    signature &&
    candidates.some((s) => {
      const computed = crypto.createHmac('sha512', s).update(rawBody).digest('hex');
      return computed === signature;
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
    if (!result.ok && result.reason === 'event_log_error') {
      return res.status(500).send('Event log error');
    }
  }

  return res.status(200).send('OK');
}
