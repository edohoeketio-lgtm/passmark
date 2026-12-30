import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, Link2, Lock, MessageCircle, RotateCcw, Send, ShieldCheck, Sparkles, Trash2, X } from 'lucide-react';
import MathText from './MathText.jsx';
import { supabase } from '../utils/supabaseClient.js';

export default function ParentSnapshotModal({ open, onClose, progress, health, onResetProgress, user }) {
  const [shareUrl, setShareUrl] = useState('');
  const [linkLoading, setLinkLoading] = useState(false);
  const [linkError, setLinkError] = useState('');
  const [copied, setCopied] = useState(false);
  const [pin, setPin] = useState('');
  const [unlocked, setUnlocked] = useState(false);
  const [error, setError] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);

  const [advisorMessages, setAdvisorMessages] = useState([]);
  const [advisorInput, setAdvisorInput] = useState('');
  const [advisorLoading, setAdvisorLoading] = useState(false);
  const advisorEndRef = useRef(null);

  const accuracy =
    progress.totalAnswered > 0 ? Math.round((progress.totalCorrect / progress.totalAnswered) * 100) : 0;

  const buildSummary = () => ({
    totalAnswered: progress.totalAnswered || 0,
    accuracy,
    streak: progress.streak || 0,
    todayCount: progress.todayCount || 0,
    dailyGoal: progress.dailyGoal || 10,
    missedTopics: Array.from(
      new Set((progress.missedQuestions || []).map((q) => `${q.subject}: ${q.topic}`))
    ),
    recentSessions: (progress.sessions || []).slice(0, 6).map((s) => ({
      exam: s.exam,
      subject: s.subjectLabel || s.subject,
      percentage: s.percentage,
      gradeOrPace: s.grade || `${s.projectedScore}/400`,
    })),
  });

  useEffect(() => {
    if (!open || !unlocked) return;
    let cancelled = false;
    setAdvisorLoading(true);

    fetch('/api/parent/advisor', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ progressSummary: buildSummary() }),
    })
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled && data?.reply) {
          setAdvisorMessages([{ role: 'advisor', text: data.reply }]);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAdvisorMessages([
            { role: 'advisor', text: 'Ask me anything about how your student is doing or how to support them!' },
          ]);
        }
      })
      .finally(() => {
        if (!cancelled) setAdvisorLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, unlocked, progress.totalAnswered]);

  useEffect(() => {
    if (unlocked) {
      advisorEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [advisorMessages, advisorLoading, unlocked]);

  if (!open) return null;

  const handleGenerateShareLink = async () => {
    if (!supabase || !user) return;
    setLinkLoading(true);
    setLinkError('');
    try {
      const { data: sess } = await supabase.auth.getSession();
      const token = sess?.session?.access_token;
      if (!token) throw new Error('Please sign in again to create your link.');
      const res = await fetch('/api/parent/link', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok || !data?.shareUrl) throw new Error(data?.error || 'Could not create link.');
      setShareUrl(data.shareUrl);
    } catch (err) {
      setLinkError(err?.message || 'Could not generate link right now.');
    } finally {
      setLinkLoading(false);
    }
  };

  const handleRevokeShareLink = async () => {
    if (!supabase || !user) return;
    setLinkLoading(true);
    setLinkError('');
    try {
      const { data: sess } = await supabase.auth.getSession();
      const token = sess?.session?.access_token;
      if (token) {
        await fetch('/api/parent/link/revoke', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
      }
      setShareUrl('');
    } finally {
      setLinkLoading(false);
    }
  };

  const handleCopyShareLink = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setLinkError('Copy failed. Long-press the link to copy manually.');
    }
  };

  const parentWhatsAppHref = shareUrl
    ? `https://wa.me/?text=${encodeURIComponent(
        `Hi Mum/Dad, here is my private Passmark progress link so you can see my JAMB/WAEC practice scores and chat with the Parent AI Advisor anytime (no login or PIN needed): ${shareUrl}`
      )}`
    : '#';

  const handleUnlock = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const res = await fetch('/api/parent/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin }),
      });
      const data = await res.json();
      if (data.ok) {
        setUnlocked(true);
      } else {
        setError('Incorrect Parent PIN. Please try again.');
      }
    } catch {
      setError('Could not verify PIN right now. Please check your connection.');
    }
  };

  const handleAskAdvisor = async (e) => {
    e.preventDefault();
    const trimmed = advisorInput.trim();
    if (!trimmed || advisorLoading) return;

    const nextHistory = [...advisorMessages, { role: 'parent', text: trimmed }];
    setAdvisorMessages(nextHistory);
    setAdvisorInput('');
    setAdvisorLoading(true);

    try {
      const res = await fetch('/api/parent/advisor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          progressSummary: buildSummary(),
          parentMessage: trimmed,
          history: nextHistory,
        }),
      });
      const data = await res.json();
      setAdvisorMessages((prev) => [...prev, { role: 'advisor', text: data.reply }]);
    } catch {
      setAdvisorMessages((prev) => [
        ...prev,
        { role: 'advisor', text: 'Could not reach the Parent Advisor right now. Try again in a moment.' },
      ]);
    } finally {
      setAdvisorLoading(false);
    }
  };

  // Group recent sessions by exam + subject
  const subjectMap = {};
  for (const s of progress.sessions || []) {
    const key = `${s.exam.toUpperCase()} · ${s.subjectLabel || s.subject}`;
    if (!subjectMap[key]) subjectMap[key] = s;
  }

  return (
    <div
      className="drawer-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Parent Progress Snapshot"
    >
      <div className="drawer-sheet drawer-sheet--parent" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <div className="sheet-handle-wrap" aria-hidden="true">
            <span className="sheet-handle" />
          </div>
          <div className="sheet-title-row">
            <div className="sheet-title-group">
              <ShieldCheck size={18} color="#244b7a" />
              <strong className="sheet-title">Parent Progress Snapshot</strong>
            </div>
            <button type="button" className="pill-btn" onClick={onClose} aria-label="Close parent snapshot">
              <X size={16} /> Close
            </button>
          </div>
        </div>

        <div className="sheet-body">
          {user && (
            <div
              style={{
                background: 'var(--jamb-soft)',
                border: '1px solid var(--jamb-border)',
                borderRadius: 14,
                padding: '13px 14px',
                marginBottom: 14,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: '0.88rem', color: 'var(--jamb)' }}>
                <Link2 size={15} /> Private Parent Link (Zero PIN)
              </div>
              <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.4 }}>
                Share one read-only WhatsApp link so Mum or Dad can check your scores and ask the Parent AI Advisor from their own phone.
              </p>
              {linkError && <p className="parent-pin-error">{linkError}</p>}
              {!shareUrl ? (
                <button
                  type="button"
                  className="primary-btn"
                  style={{ width: '100%' }}
                  onClick={handleGenerateShareLink}
                  disabled={linkLoading}
                >
                  {linkLoading ? 'Creating link...' : 'Generate Parent Link'}
                </button>
              ) : (
                <>
                  <div
                    style={{
                      background: 'var(--surface)',
                      border: '1px solid var(--border)',
                      borderRadius: 10,
                      padding: '8px 10px',
                      fontSize: '0.78rem',
                      fontFamily: 'var(--font-mono)',
                      wordBreak: 'break-all',
                    }}
                  >
                    {shareUrl}
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <a
                      href={parentWhatsAppHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="primary-btn"
                      style={{ flex: 1, textDecoration: 'none' }}
                    >
                      <MessageCircle size={15} /> Share on WhatsApp
                    </a>
                    <button type="button" className="secondary-btn" onClick={handleCopyShareLink}>
                      {copied ? <Check size={15} /> : <Copy size={15} />} {copied ? 'Copied' : 'Copy'}
                    </button>
                    <button
                      type="button"
                      className="secondary-btn"
                      aria-label="Revoke parent link"
                      onClick={handleRevokeShareLink}
                      disabled={linkLoading}
                    >
                      <Trash2 size={15} color="#a83232" />
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
          {!unlocked ? (
            user ? (
              <div className="parent-pin-form">
                <button
                  type="button"
                  className="secondary-btn"
                  style={{ width: '100%' }}
                  onClick={() => setUnlocked(true)}
                >
                  <ShieldCheck size={15} color="#1b6b4a" /> View Progress Snapshot &amp; AI Advisor
                </button>
              </div>
            ) : (
              <div className="parent-pin-form">
                <p className="parent-pin-hint">
                  Sign in to create a private WhatsApp link for Mum or Dad. No PIN or password needed.
                </p>
                <button
                  type="button"
                  className="secondary-btn"
                  style={{ width: '100%' }}
                  onClick={() => setUnlocked(true)}
                >
                  <ShieldCheck size={15} color="#1b6b4a" /> Preview Local Progress
                </button>
              </div>
            )
          ) : (
            <div className="parent-snapshot-content">
              <div className="stat-grid">
                <div className="stat-box">
                  <div className="stat-val">{progress.streak} days</div>
                  <div className="stat-lbl">Study Streak</div>
                </div>
                <div className="stat-box">
                  <div className="stat-val">
                    {progress.todayCount}/{progress.dailyGoal}
                  </div>
                  <div className="stat-lbl">Today's Micro-Goal</div>
                </div>
                <div className="stat-box">
                  <div className="stat-val">{progress.totalAnswered}</div>
                  <div className="stat-lbl">Questions Practiced</div>
                </div>
                <div className="stat-box">
                  <div className="stat-val">{accuracy}%</div>
                  <div className="stat-lbl">Overall Accuracy</div>
                </div>
              </div>

              <div className="parent-section">
                <div className="section-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Sparkles size={13} color="#d97724" /> Parent AI Advisor
                </div>
                <div className="chat-thread" style={{ marginBottom: 10 }}>
                  {advisorMessages.map((m, idx) => (
                    <div
                      key={idx}
                      className={`chat-bubble ${m.role === 'parent' ? 'student' : 'tutor'}`}
                    >
                      <div className="chat-bubble-body math-content">
                        <MathText text={m.text} />
                      </div>
                    </div>
                  ))}
                  {advisorLoading && (
                    <div className="chat-bubble tutor">Reviewing study progress...</div>
                  )}
                  <div ref={advisorEndRef} />
                </div>
                <form className="chat-form" onSubmit={handleAskAdvisor}>
                  <input
                    className="chat-input"
                    placeholder="Ask how your student is doing or how to help them..."
                    value={advisorInput}
                    onChange={(e) => setAdvisorInput(e.target.value)}
                  />
                  <button
                    className="primary-btn chat-send-btn"
                    type="submit"
                    disabled={!advisorInput.trim() || advisorLoading}
                    aria-label="Send to Parent Advisor"
                  >
                    <Send size={16} />
                  </button>
                </form>
              </div>

              <div className="parent-section">
                <div className="section-label">Recent Exam Readiness</div>
                {Object.keys(subjectMap).length === 0 ? (
                  <p className="parent-empty-note">
                    No completed sets yet. Once a set is finished, the JAMB /400 pace or WAEC/NECO A1–F9 grade
                    will appear here.
                  </p>
                ) : (
                  <div className="readiness-list">
                    {Object.entries(subjectMap).map(([label, s]) => (
                      <div key={label} className="readiness-row">
                        <span className="readiness-label">
                          <strong>{label}</strong>
                        </span>
                        <span className={`readiness-score ${s.passedForUni ? 'is-pass' : 'is-warn'}`}>
                          {s.grade ? `${s.grade} (${s.percentage}%)` : `${s.projectedScore}/400`}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="parent-section">
                <div className="section-label">Tricky Topics in Quick Fix ({progress.missedQuestions.length})</div>
                {progress.missedQuestions.length === 0 ? (
                  <p className="parent-empty-note">All caught up. Zero pending missed questions.</p>
                ) : (
                  <div className="topic-chip-list">
                    {Array.from(new Set(progress.missedQuestions.map((q) => `${q.subject}: ${q.topic}`)))
                      .slice(0, 6)
                      .map((t) => (
                        <span key={t} className="topic-chip">
                          {t}
                        </span>
                      ))}
                  </div>
                )}
              </div>

              <div className="system-status-box">
                <strong>System Status:</strong> AI Tutor ({health?.openaiConfigured ? 'OpenAI Live' : 'Built-in Fallback'})
                {' · '}Past Questions ({health?.alocConfigured ? 'ALOC Live' : 'Curated Bank'})
                {' · '}Cloud Sync ({health?.cloudSyncEnabled ? 'Live Across Devices' : 'Local Only'})
              </div>

              {onResetProgress && (
                <div style={{ paddingTop: 4 }}>
                  {!confirmReset ? (
                    <button
                      type="button"
                      className="secondary-btn"
                      style={{ width: '100%' }}
                      onClick={() => setConfirmReset(true)}
                    >
                      <RotateCcw size={15} /> Reset Test Progress (Start Fresh)
                    </button>
                  ) : (
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button
                        type="button"
                        className="primary-btn"
                        style={{ background: '#b83b3b' }}
                        onClick={() => {
                          onResetProgress();
                          setConfirmReset(false);
                        }}
                      >
                        Confirm Clear All
                      </button>
                      <button
                        type="button"
                        className="secondary-btn"
                        onClick={() => setConfirmReset(false)}
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
