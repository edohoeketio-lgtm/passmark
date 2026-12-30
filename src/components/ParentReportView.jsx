import React, { useEffect, useRef, useState } from 'react';
import { Crown, Send, ShieldCheck, Sparkles } from 'lucide-react';
import MathText from './MathText.jsx';

const STARTER_PROMPTS = [
  'Is my student on track for their target?',
  'Which subject needs the most focus this week?',
  'How can I encourage them without nagging?',
];

export default function ParentReportView({ code, onExit }) {
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [parentEmail, setParentEmail] = useState('');
  const [payLoading, setPayLoading] = useState(false);
  const [payNotice, setPayNotice] = useState('');
  const endRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    fetch(`/api/parent/report?code=${encodeURIComponent(code)}`)
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok || !data?.ok) throw new Error(data?.error || 'Could not load progress report.');
        return data;
      })
      .then((data) => {
        if (cancelled) return;
        setReport(data);
        const s = data.student;
        setChatLoading(true);
        return fetch('/api/parent/advisor', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            progressSummary: {
              totalAnswered: s.totalAnswered,
              accuracy: s.accuracy,
              streak: s.streak,
              todayCount: 0,
              dailyGoal: s.dailyGoal,
              missedTopics: [],
              recentSessions: data.recentSessions.map((rs) => ({
                exam: rs.exam,
                subject: rs.subject,
                percentage: rs.percentage,
                gradeOrPace: rs.grade || `${rs.projectedScore || 0}/400`,
              })),
            },
          }),
        })
          .then((r) => r.json())
          .then((ai) => {
            if (!cancelled && ai?.reply) {
              setMessages([{ role: 'advisor', text: ai.reply }]);
            }
          })
          .catch(() => {});
      })
      .catch((err) => {
        if (!cancelled) setError(err?.message || 'This link is invalid or has been revoked.');
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
          setChatLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [code]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages, chatLoading]);

  const askAdvisor = async (text) => {
    const trimmed = text.trim();
    if (!trimmed || chatLoading || !report) return;
    const s = report.student;
    const nextHistory = [...messages, { role: 'parent', text: trimmed }];
    setMessages(nextHistory);
    setInput('');
    setChatLoading(true);
    try {
      const res = await fetch('/api/parent/advisor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          progressSummary: {
            totalAnswered: s.totalAnswered,
            accuracy: s.accuracy,
            streak: s.streak,
            todayCount: 0,
            dailyGoal: s.dailyGoal,
            missedTopics: [],
            recentSessions: report.recentSessions.map((rs) => ({
              exam: rs.exam,
              subject: rs.subject,
              percentage: rs.percentage,
              gradeOrPace: rs.grade || `${rs.projectedScore || 0}/400`,
            })),
          },
          parentMessage: trimmed,
          history: nextHistory,
        }),
      });
      const data = await res.json();
      setMessages((prev) => [...prev, { role: 'advisor', text: data.reply || 'Keep cheering them on steadily.' }]);
    } catch {
      setMessages((prev) => [...prev, { role: 'advisor', text: 'Could not reach the advisor right now. Please try again.' }]);
    } finally {
      setChatLoading(false);
    }
  };

  const handlePaySeason = async () => {
    const cleanEmail = parentEmail.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setPayNotice('Enter your email above so Paystack can send your receipt.');
      return;
    }
    setPayLoading(true);
    setPayNotice('');
    try {
      const res = await fetch('/api/payments/initialize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          planId: 'season',
          email: cleanEmail,
          userId: report?.student?.id || null,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.authorizationUrl) {
        setPayNotice(data?.error || 'Could not start Paystack checkout.');
        return;
      }
      window.location.href = data.authorizationUrl;
    } catch {
      setPayNotice('Payment server unreachable. Please try again.');
    } finally {
      setPayLoading(false);
    }
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand-lockup">
          <svg className="brand-mark" viewBox="0 0 32 32" fill="none" aria-hidden="true">
            <rect width="32" height="32" rx="8" fill="#1B6B4A" />
            <path d="M9.5 16.8l4.1 4.1 8.9-9.1" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="24.5" cy="23.5" r="2.5" fill="#D97724" />
          </svg>
          <div className="brand">
            <span className="brand-title">Passmark</span>
            <span className="brand-sub">Parent Progress Report</span>
          </div>
        </div>
        <button type="button" className="pill-btn" onClick={onExit}>
          Student View
        </button>
      </header>

      <main className="home-main">
        {loading && <div className="hero-card">Loading private progress report...</div>}
        {!loading && error && (
          <div className="hero-card">
            <h1 className="hero-greeting" style={{ fontSize: '1.25rem', marginBottom: 6 }}>Link unavailable</h1>
            <p className="hero-sub" style={{ marginBottom: 0 }}>{error}</p>
          </div>
        )}

        {!loading && report && (
          <>
            <section className="hero-card">
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                <ShieldCheck size={15} color="#1b6b4a" />
                <span className="recommended-eyebrow" style={{ margin: 0 }}>Private Read-Only Report</span>
              </div>
              <h1 className="hero-greeting">{report.student.firstName}</h1>
              <p className="hero-sub" style={{ marginBottom: 14 }}>
                Target: {report.student.targetExam} {report.student.examYear}
                {report.student.targetExam === 'JAMB' ? ` (${report.student.targetScore}/400)` : ' (A1–C6 Credits)'}
                {report.isPro ? ' · Pro Active' : ' · Free Plan'}
              </p>

              <div className="stat-grid">
                <div className="stat-box">
                  <div className="stat-val">{report.student.streak}d</div>
                  <div className="stat-lbl">Study Streak</div>
                </div>
                <div className="stat-box">
                  <div className="stat-val">{report.student.accuracy}%</div>
                  <div className="stat-lbl">Accuracy</div>
                </div>
                <div className="stat-box">
                  <div className="stat-val">{report.student.totalAnswered}</div>
                  <div className="stat-lbl">Questions Practiced</div>
                </div>
                <div className="stat-box">
                  <div className="stat-val">{report.student.dailyGoal}</div>
                  <div className="stat-lbl">Daily Goal</div>
                </div>
              </div>
            </section>

            {report.recentSessions.length > 0 && (
              <section className="hero-card">
                <div className="section-label" style={{ marginTop: 0 }}>Recent Sessions</div>
                <div className="readiness-list">
                  {report.recentSessions.map((rs, idx) => (
                    <div key={idx} className="readiness-row">
                      <span className="readiness-label">
                        <strong>{rs.exam}</strong> · {rs.subject.replace(/-/g, ' ')}
                      </span>
                      <span className={`readiness-score ${rs.passedForUni ? 'is-pass' : 'is-warn'}`}>
                        {rs.grade
                          ? `${rs.grade} (${rs.percentage}%)`
                          : rs.exam === 'JAMB' && rs.projectedScore
                            ? `${rs.projectedScore}/400`
                            : `${rs.percentage}%`}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}

            <section className="hero-card">
              <div className="section-label" style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Sparkles size={13} color="#8f5106" /> Parent AI Advisor
              </div>
              <div className="chat-thread" style={{ marginBottom: 10 }}>
                {messages.map((m, idx) => (
                  <div key={idx} className={`chat-bubble ${m.role === 'parent' ? 'student' : 'tutor'}`}>
                    <div className="chat-bubble-body math-content">
                      <MathText text={m.text} />
                    </div>
                  </div>
                ))}
                {chatLoading && <div className="chat-bubble tutor">Reviewing progress...</div>}
                <div ref={endRef} />
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
                {STARTER_PROMPTS.map((qp) => (
                  <button
                    key={qp}
                    type="button"
                    className="pill-btn"
                    style={{ fontSize: '0.76rem' }}
                    onClick={() => askAdvisor(qp)}
                    disabled={chatLoading}
                  >
                    {qp}
                  </button>
                ))}
              </div>

              <form
                className="chat-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  askAdvisor(input);
                }}
              >
                <input
                  className="chat-input"
                  placeholder="Ask about their progress or how to support them..."
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                />
                <button
                  type="submit"
                  className="primary-btn chat-send-btn"
                  disabled={!input.trim() || chatLoading}
                  aria-label="Send message to Parent Advisor"
                >
                  <Send size={16} />
                </button>
              </form>
            </section>

            {!report.isPro && (
              <section className="hero-card" style={{ borderColor: 'var(--jamb-border)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                  <Crown size={15} color="#8f5106" />
                  <span className="recommended-eyebrow" style={{ margin: 0, color: 'var(--neco)' }}>Support Their Prep</span>
                </div>
                <p style={{ margin: '4px 0 12px', fontSize: '0.88rem', color: 'var(--text-muted)' }}>
                  Unlock unlimited practice, full 180-question JAMB mocks, and AI WAEC/NECO theory marking for {report.student.firstName} with one payment (₦6,000 for 4 months, no auto-debit).
                </p>
                {payNotice && (
                  <div style={{ fontSize: '0.8rem', color: 'var(--warn)', marginBottom: 8 }}>{payNotice}</div>
                )}
                <input
                  type="email"
                  className="chat-input"
                  style={{ width: '100%', marginBottom: 10 }}
                  placeholder="Your email for Paystack receipt"
                  value={parentEmail}
                  onChange={(e) => setParentEmail(e.target.value)}
                />
                <button
                  type="button"
                  className="primary-btn"
                  style={{ width: '100%' }}
                  onClick={handlePaySeason}
                  disabled={payLoading}
                >
                  {payLoading ? 'Opening Paystack...' : 'Unlock Exam Season Pass (₦6,000)'}
                </button>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
