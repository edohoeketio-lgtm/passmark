import React, { useEffect, useState } from 'react';
import { Check, Crown, MessageCircle, X } from 'lucide-react';

export const PASSMARK_PLANS = [
  {
    id: 'monthly',
    name: 'Monthly Pass',
    price: 2000,
    priceLabel: '₦2,000',
    period: '30 days',
    note: 'Flexible access for a full month (no surprise card auto-debit)',
  },
  {
    id: 'season',
    name: 'Exam Season Pass',
    price: 6000,
    priceLabel: '₦6,000',
    period: '4 months',
    badge: 'Best Value',
    note: 'One-time payment covering a full JAMB or WAEC sprint (₦1,500/mo)',
  },
];

const PRO_PERKS = [
  'Full timed JAMB, WAEC & NECO CBT simulations',
  'Unlimited Passmark Coach explanations & anti-cheat hints',
  'AI WAEC/NECO Paper II Theory & Essay marking',
  'Parent AI Advisor progress updates & weak-topic plan',
];

export default function PricingModal({ open, onClose, profile, progress, user, reason, hasProAccess = false, activeSub = null, isAdmin = false, onRefreshStatus }) {
  const [selectedId, setSelectedId] = useState('season');
  const [email, setEmail] = useState(user?.email || profile?.email || '');
  const [loading, setLoading] = useState(false);
  const [waLoading, setWaLoading] = useState(false);
  const [waReadyUrl, setWaReadyUrl] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!open) {
      setNotice('');
      setWaReadyUrl('');
      setLoading(false);
      setWaLoading(false);
      return;
    }
    const nextEmail = user?.email || profile?.email || '';
    if (nextEmail) setEmail(nextEmail);
  }, [open, user?.email, profile?.email]);

  if (!open) return null;

  const selectedPlan = PASSMARK_PLANS.find((p) => p.id === selectedId) || PASSMARK_PLANS[1];
  const accuracy =
    progress?.totalAnswered > 0 ? Math.round((progress.totalCorrect / progress.totalAnswered) * 100) : null;

  const buildParentWhatsAppUrl = (paymentUrl = '') => {
    const scoreLine =
      accuracy !== null
        ? `Current practice accuracy is ${accuracy}% across ${progress.totalAnswered} questions.`
        : 'Starting focused exam prep this week.';
    const linkLine = paymentUrl
      ? ` You can pay directly with this secure Paystack link: ${paymentUrl}`
      : ' I will share the payment link right away.';
    const text = `Hi Mum/Dad, I'm preparing for my ${String(profile?.targetExam || 'JAMB').toUpperCase()} exams using Passmark (calm CBT practice + AI Study Coach + WAEC/NECO theory marking). ${scoreLine} Can you please help me unlock the ${selectedPlan.name} (${selectedPlan.priceLabel} one-time for ${selectedPlan.period})? It also includes a Parent Progress Advisor so you can check how I'm doing anytime.${linkLine}`;
    return `https://wa.me/?text=${encodeURIComponent(text)}`;
  };

  const handleParentWhatsApp = async () => {
    const cleanEmail = email.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setNotice('Enter an email address above first so Paystack can generate your secure payment link.');
      return;
    }
    setWaLoading(true);
    setWaReadyUrl('');
    setNotice('');
    try {
      const res = await fetch('/api/payments/initialize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          planId: selectedPlan.id,
          email: cleanEmail,
          userId: user?.id || null,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.authorizationUrl) {
        setNotice(data?.error || 'Could not generate a payment link right now.');
        return;
      }
      const waUrl = buildParentWhatsAppUrl(data.authorizationUrl);
      setWaReadyUrl(waUrl);
      const opened = window.open(waUrl, '_blank', 'noopener,noreferrer');
      if (!opened) {
        setNotice('Payment link ready. Tap "Open WhatsApp" below to send it to Mum or Dad.');
      }
    } catch {
      setNotice('Could not reach the payment server. Please try again.');
    } finally {
      setWaLoading(false);
    }
  };

  const handleCheckout = async () => {
    const cleanEmail = email.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setNotice('Enter a valid email address above so Paystack can send your receipt.');
      return;
    }
    setLoading(true);
    setNotice('');
    try {
      const res = await fetch('/api/payments/initialize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          planId: selectedPlan.id,
          email: cleanEmail,
          userId: user?.id || null,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.authorizationUrl) {
        setNotice(data?.error || 'Could not start Paystack checkout right now.');
        return;
      }
      window.location.href = data.authorizationUrl;
    } catch {
      setNotice('Could not reach the payment server. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const expiryLabel = activeSub?.expires_at
    ? new Date(activeSub.expires_at).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' })
    : null;
  const planName = activeSub?.plan === 'season' ? 'Exam Season Pass' : activeSub?.plan === 'monthly' ? 'Monthly Pass' : isAdmin ? 'Admin Pro Access' : 'Passmark Pro';

  return (
    <div className="drawer-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label="Passmark Pro Plans">
      <div className="drawer-sheet drawer-sheet--parent" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <div className="sheet-handle-wrap" aria-hidden="true">
            <span className="sheet-handle" />
          </div>
          <div className="sheet-title-row">
            <div className="sheet-title-group">
              <Crown size={18} color={hasProAccess ? '#1b6b4a' : '#d97724'} />
              <strong className="sheet-title">{hasProAccess ? 'Passmark Pro Active' : 'Unlock Passmark Pro'}</strong>
            </div>
            <button type="button" className="pill-btn" onClick={onClose} aria-label="Close plans">
              <X size={16} /> Close
            </button>
          </div>
        </div>

        <div className="sheet-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {hasProAccess ? (
            <>
              <div
                role="status"
                style={{
                  background: 'var(--jamb-soft)',
                  border: '1px solid var(--jamb-border)',
                  borderRadius: 14,
                  padding: '16px 18px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: '1rem', color: 'var(--jamb)' }}>
                  <Check size={18} /> You are on Passmark Pro
                </div>
                <div style={{ fontSize: '0.88rem', color: 'var(--text)' }}>
                  Current plan: <strong>{planName}</strong>
                </div>
                <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                  {expiryLabel ? `Active until ${expiryLabel}. Payment received, no further payment needed.` : 'Full unlimited access is active on your account.'}
                </div>
              </div>

              <div
                style={{
                  background: 'var(--bg)',
                  border: '1px solid var(--border)',
                  borderRadius: 12,
                  padding: '12px 14px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                {PRO_PERKS.map((perk) => (
                  <div key={perk} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.84rem', color: '#334155' }}>
                    <Check size={14} color="#1b6b4a" />
                    <span>{perk}</span>
                  </div>
                ))}
              </div>

              <button type="button" className="primary-btn" style={{ width: '100%' }} onClick={onClose}>
                Done
              </button>
            </>
          ) : (
            <>
          {reason && (
            <div
              role="status"
              style={{
                background: 'var(--warn-soft)',
                border: '1px solid var(--warn-border)',
                color: 'var(--warn)',
                borderRadius: 10,
                padding: '10px 12px',
                fontSize: '0.84rem',
                fontWeight: 600,
                lineHeight: 1.4,
              }}
            >
              {reason}
            </div>
          )}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {PASSMARK_PLANS.map((plan) => {
              const active = plan.id === selectedId;
              return (
                <button
                  key={plan.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(plan.id);
                    setWaReadyUrl('');
                    setNotice('');
                  }}
                  style={{
                    textAlign: 'left',
                    padding: '12px 14px',
                    borderRadius: 12,
                    border: active ? '2px solid var(--jamb)' : '1px solid var(--border)',
                    background: active ? 'var(--jamb-soft)' : 'var(--surface)',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontWeight: 700, fontSize: '0.96rem', color: 'var(--text)' }}>
                      {plan.name}{' '}
                      {plan.badge && (
                        <span
                          style={{
                            marginLeft: 6,
                            fontSize: '0.7rem',
                            fontWeight: 700,
                            padding: '2px 7px',
                            borderRadius: 99,
                            background: 'var(--neco)',
                            color: '#fff',
                          }}
                        >
                          {plan.badge}
                        </span>
                      )}
                    </span>
                    <span style={{ fontWeight: 700, fontSize: '1rem', color: 'var(--jamb)', fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums' }}>
                      {plan.priceLabel}
                      <span style={{ fontSize: '0.74rem', fontWeight: 500, color: '#475569', fontFamily: 'var(--font-sans)' }}> / {plan.period}</span>
                    </span>
                  </div>
                  <span style={{ fontSize: '0.8rem', color: '#475569' }}>{plan.note}</span>
                </button>
              );
            })}
          </div>

          <div
            style={{
              background: 'var(--bg)',
              border: '1px solid var(--border)',
              borderRadius: 12,
              padding: '12px 14px',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            {PRO_PERKS.map((perk) => (
              <div key={perk} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.84rem', color: '#334155' }}>
                <Check size={14} color="#1b6b4a" />
                <span>{perk}</span>
              </div>
            ))}
          </div>

          {notice && (
            <div style={{ fontSize: '0.82rem', color: '#1b6b4a', background: '#f0f7f4', padding: '10px 12px', borderRadius: 10 }}>
              {notice}
            </div>
          )}

          <input
            type="email"
            className="chat-input"
            style={{ width: '100%' }}
            placeholder="Your email for Paystack receipt"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />

          <button type="button" className="primary-btn" style={{ width: '100%' }} onClick={handleCheckout} disabled={loading}>
            {loading ? 'Opening Paystack...' : `Pay ${selectedPlan.priceLabel} with Paystack`}
          </button>

          <button
            type="button"
            className="secondary-btn"
            style={{ width: '100%', textAlign: 'center', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}
            onClick={handleParentWhatsApp}
            disabled={waLoading || loading}
          >
            <MessageCircle size={16} color="#1b6b4a" /> {waLoading ? 'Creating payment link...' : 'Ask Mum / Dad to Pay via WhatsApp'}
          </button>

          {waReadyUrl && (
            <a
              href={waReadyUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="primary-btn"
              style={{ width: '100%', textAlign: 'center', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}
            >
              <MessageCircle size={16} /> Open WhatsApp with Payment Link
            </a>
          )}
          {user && onRefreshStatus && (
            <button
              type="button"
              onClick={async () => {
                setRefreshing(true);
                setNotice('');
                const found = await onRefreshStatus();
                setRefreshing(false);
                if (!found) {
                  setNotice('No active Pro payment found yet. If you just paid, give it a few seconds and tap again.');
                }
              }}
              disabled={refreshing}
              style={{
                minHeight: 40,
                fontSize: '0.8rem',
                fontWeight: 600,
                color: 'var(--text-muted)',
                textDecoration: 'underline',
                alignSelf: 'center',
              }}
            >
              {refreshing ? 'Checking payment status...' : 'Already paid? Refresh status'}
            </button>
          )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
