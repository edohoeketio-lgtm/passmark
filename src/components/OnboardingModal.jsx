import React, { useEffect, useState } from 'react';
import { ArrowRight, X } from 'lucide-react';

const EXAM_OPTIONS = [
  { id: 'jamb', label: 'JAMB (UTME)' },
  { id: 'waec', label: 'WAEC (WASSCE)' },
  { id: 'neco', label: 'NECO (SSCE)' },
];

const SCORE_TARGETS = [200, 240, 270, 300];

export default function OnboardingModal({ open, initialProfile, onSave, onClose }) {
  const [firstName, setFirstName] = useState(initialProfile?.firstName || '');
  const [targetExam, setTargetExam] = useState(initialProfile?.targetExam || 'jamb');
  const [targetScore, setTargetScore] = useState(initialProfile?.targetScore || 250);
  const [examYear, setExamYear] = useState(initialProfile?.examYear || '2027');

  useEffect(() => {
    if (!open || !initialProfile) return;
    setFirstName(initialProfile.firstName || '');
    setTargetExam(initialProfile.targetExam || 'jamb');
    setTargetScore(initialProfile.targetScore || 250);
    setExamYear(initialProfile.examYear || '2027');
  }, [open, initialProfile]);

  if (!open) return null;

  const handleSubmit = (e) => {
    e.preventDefault();
    const cleaned = firstName.trim();
    if (!cleaned) return;
    onSave({
      firstName: cleaned,
      targetExam,
      targetScore: Number(targetScore) || 250,
      examYear: String(examYear || '2027'),
      updatedAt: new Date().toISOString(),
    });
  };

  return (
    <div className="drawer-backdrop" role="dialog" aria-modal="true" aria-label="Welcome to Passmark">
      <div className="drawer-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <div className="sheet-handle-wrap" aria-hidden="true">
            <span className="sheet-handle" />
          </div>
          <div className="sheet-title-row">
            <strong className="sheet-title">Personalize Passmark</strong>
            {onClose && (
              <button type="button" className="pill-btn" onClick={onClose} aria-label="Skip setup">
                <X size={16} /> Skip
              </button>
            )}
          </div>
        </div>

        <form className="sheet-body" onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.92rem' }}>
            Quick 15-second setup so we can track your exam goal and keep your practice calm and focused.
          </p>

          <div>
            <label className="section-label" htmlFor="pm-first-name" style={{ display: 'block', marginBottom: 6 }}>
              Your First Name
            </label>
            <input
              id="pm-first-name"
              type="text"
              className="chat-input"
              style={{ width: '100%' }}
              placeholder="e.g. Chidi, Amina, Tobi..."
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              autoFocus
              required
            />
          </div>

          <div>
            <div className="section-label" style={{ marginBottom: 8 }}>Primary Exam</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {EXAM_OPTIONS.map((ex) => (
                <button
                  key={ex.id}
                  type="button"
                  className={targetExam === ex.id ? 'primary-btn' : 'secondary-btn'}
                  style={{ flex: '1 1 30%', padding: '10px 12px', fontSize: '0.84rem' }}
                  onClick={() => setTargetExam(ex.id)}
                >
                  {ex.label}
                </button>
              ))}
            </div>
          </div>

          {targetExam === 'jamb' && (
            <div>
              <div className="section-label" style={{ marginBottom: 8 }}>Target JAMB Score</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {SCORE_TARGETS.map((sc) => (
                  <button
                    key={sc}
                    type="button"
                    className={Number(targetScore) === sc ? 'primary-btn' : 'secondary-btn'}
                    style={{ flex: '1 1 20%', padding: '10px 8px', fontSize: '0.84rem' }}
                    onClick={() => setTargetScore(sc)}
                  >
                    {sc}+
                  </button>
                ))}
              </div>
            </div>
          )}

          <div>
            <label className="section-label" htmlFor="pm-exam-year" style={{ display: 'block', marginBottom: 6 }}>
              Exam Year
            </label>
            <input
              id="pm-exam-year"
              type="text"
              className="chat-input"
              style={{ width: '100%' }}
              value={examYear}
              onChange={(e) => setExamYear(e.target.value)}
            />
          </div>

          <button type="submit" className="primary-btn" style={{ width: '100%', marginTop: 4 }} disabled={!firstName.trim()}>
            Start Studying <ArrowRight size={16} />
          </button>
        </form>
      </div>
    </div>
  );
}
