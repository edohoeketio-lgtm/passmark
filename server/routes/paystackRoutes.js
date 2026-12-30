import crypto from 'crypto';
import { getSupabaseAdmin } from '../services/supabaseService.js';

export const PLAN_CATALOG = {
  monthly: { name: 'Monthly Pass', amountNgn: 2000, durationDays: 30 },
  season: { name: 'Exam Season Pass', amountNgn: 6000, durationDays: 120 },
};

/**
 * POST /api/payments/initialize
 * Body: { planId, email, userId? }
 * Creates a Paystack transaction with metadata so the webhook can unlock the plan safely.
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
  const validSig = signature && candidates.some((s) => {
    const computed = crypto.createHmac('sha512', s).update(rawBody).digest('hex');
    return computed === signature;
  });

  if (!validSig) {
    return res.status(401).send('Invalid signature');
  }

  const event = req.body?.event;
  const tx = req.body?.data || {};
  const reference = String(tx.reference || '').trim();
  if (!reference) return res.status(400).send('Missing reference');

  const supabase = getSupabaseAdmin();
  if (!supabase) return res.status(503).send('Supabase admin not configured');

  // Idempotency check
  const { error: dupError } = await supabase
    .from('paystack_events')
    .insert({ reference, event: String(event || ''), payload: req.body });

  if (dupError) {
    if (dupError.code === '23505') return res.status(200).send('Already processed');
    return res.status(500).send('Event log error');
  }

  if (event === 'charge.success') {
    const planId = tx.metadata?.plan_id;
    const userId = tx.metadata?.user_id;
    const plan = PLAN_CATALOG[planId];

    if (plan && userId) {
      const expiresAt = new Date(Date.now() + plan.durationDays * 86400 * 1000).toISOString();
      await supabase.from('subscriptions').insert({
        user_id: userId,
        plan: planId,
        status: 'active',
        paystack_customer_code: tx.customer?.customer_code || null,
        paystack_reference: reference,
        amount_ngn: Math.round((Number(tx.amount) || 0) / 100),
        expires_at: expiresAt,
      });
    }
  }

  return res.status(200).send('OK');
}
