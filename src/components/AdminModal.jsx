import React, { useEffect, useState } from 'react';
import { RefreshCw, Shield, X } from 'lucide-react';
import { supabase } from '../utils/supabaseClient.js';

export default function AdminModal({ open, onClose }) {
  const [tab, setTab] = useState('students'); // 'students' | 'payments' | 'questions'
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);

  const getToken = async () => {
    if (!supabase) return null;
    const { data: s } = await supabase.auth.getSession();
    return s?.session?.access_token || null;
  };

  const fetchOverview = async () => {
    setLoading(true);
    setError('');
    try {
      const token = await getToken();
      if (!token) throw new Error('Please sign in with your admin account first.');
      const res = await fetch('/api/admin/overview', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Could not load admin overview.');
      setData(json);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) fetchOverview();
  }, [open]);

  if (!open) return null;

  const grantPro = async (userId) => {
    setBusyId(userId);
    try {
      const token = await getToken();
      const res = await fetch('/api/admin/grant-pro', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ userId, plan: 'monthly', days: 30 }),
      });
      if (res.ok) await fetchOverview();
    } finally {
      setBusyId(null);
    }
  };

  const revokePro = async (subscriptionId) => {
    setBusyId(subscriptionId);
    try {
      const token = await getToken();
      const res = await fetch('/api/admin/revoke-pro', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ subscriptionId }),
      });
      if (res.ok) await fetchOverview();
    } finally {
      setBusyId(null);
    }
  };

  const kpis = data?.kpis || {};

  return (
    <div className="drawer-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label="Passmark Admin">
      <div className="drawer-sheet drawer-sheet--parent" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 680 }}>
        <div className="sheet-header">
          <div className="sheet-handle-wrap" aria-hidden="true">
            <span className="sheet-handle" />
          </div>
          <div className="sheet-title-row">
            <div className="sheet-title-group">
              <Shield size={18} color="#1b6b4a" />
              <strong className="sheet-title">Passmark Admin</strong>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button type="button" className="pill-btn" onClick={fetchOverview} disabled={loading}>
                <RefreshCw size={14} /> Refresh
              </button>
              <button type="button" className="pill-btn" onClick={onClose}>
                <X size={16} /> Close
              </button>
            </div>
          </div>
        </div>

        <div className="sheet-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {error && (
            <div style={{ fontSize: '0.84rem', color: '#b83b3b', background: '#fef2f2', padding: '10px 12px', borderRadius: 10 }}>
              {error}
            </div>
          )}

          {loading && !data && <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>Loading live stats...</p>}

          {data && (
            <>
              <div className="stat-grid">
                <div className="stat-box">
                  <div className="stat-val">{kpis.totalStudents ?? 0}</div>
                  <div className="stat-lbl">Students</div>
                </div>
                <div className="stat-box">
                  <div className="stat-val">{kpis.activePro ?? 0}</div>
                  <div className="stat-lbl">Active Pro</div>
                </div>
                <div className="stat-box">
                  <div className="stat-val">₦{Number(kpis.totalRevenueNgn || 0).toLocaleString()}</div>
                  <div className="stat-lbl">Revenue</div>
                </div>
                <div className="stat-box">
                  <div className="stat-val">{kpis.totalQuestions ?? 0}</div>
                  <div className="stat-lbl">Questions</div>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 6 }}>
                {[
                  { id: 'students', label: `Students (${data.students?.length || 0})` },
                  { id: 'payments', label: `Payments (${data.payments?.length || 0})` },
                  { id: 'questions', label: 'Question Bank' },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className={tab === t.id ? 'primary-btn' : 'secondary-btn'}
                    style={{ flex: 1, padding: '8px 10px', fontSize: '0.78rem' }}
                    onClick={() => setTab(t.id)}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {tab === 'students' && (
                <div className="readiness-list">
                  {data.students?.length === 0 ? (
                    <p className="parent-empty-note">No students signed up yet.</p>
                  ) : (
                    data.students.map((st) => (
                      <div key={st.id} className="readiness-row" style={{ flexWrap: 'wrap', gap: 8 }}>
                        <div style={{ flex: 1, minWidth: 160 }}>
                          <strong>{st.first_name || 'Student'}</strong>{' '}
                          <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                            ({String(st.target_exam || 'jamb').toUpperCase()} · {st.streak || 0}d · {st.accuracy || 0}% · {st.total_answered || 0}Q)
                          </span>
                        </div>
                        {st.activeSub ? (
                          <button
                            type="button"
                            className="pill-btn"
                            disabled={busyId === st.activeSub.id}
                            onClick={() => revokePro(st.activeSub.id)}
                            style={{ color: '#b83b3b' }}
                          >
                            Pro ({st.activeSub.plan}) · Revoke
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="pill-btn"
                            disabled={busyId === st.id}
                            onClick={() => grantPro(st.id)}
                          >
                            Grant 30d Pro
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}

              {tab === 'payments' && (
                <div className="readiness-list">
                  {data.payments?.length === 0 ? (
                    <p className="parent-empty-note">No subscriptions or payments recorded yet.</p>
                  ) : (
                    data.payments.map((p) => (
                      <div key={p.id} className="readiness-row" style={{ flexWrap: 'wrap', gap: 6 }}>
                        <span>
                          <strong>{String(p.plan || '').toUpperCase()}</strong>{' '}
                          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                            · {p.status} · {p.paystack_reference || 'manual'}
                          </span>
                        </span>
                        <span className="readiness-score is-pass">
                          ₦{Number(p.amount_ngn || 0).toLocaleString()}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}

              {tab === 'questions' && (
                <div className="readiness-list">
                  {(data.questionBreakdown || []).map((q) => (
                    <div key={q.label} className="readiness-row">
                      <span>{q.label}</span>
                      <span className="readiness-score is-pass">{q.count} Qs</span>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
