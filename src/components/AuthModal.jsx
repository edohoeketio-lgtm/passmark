import React, { useEffect, useState } from 'react';
import { Crown, LogOut, Mail, ShieldCheck, X } from 'lucide-react';
import { supabase } from '../utils/supabaseClient.js';
import { clearLocalSessionData } from '../utils/storage.js';

export default function AuthModal({ open, onClose, user, onAuthSuccess, hasProAccess = false, activeSub = null, isAdmin = false }) {
  const [mode, setMode] = useState('signin'); // 'signin' | 'signup'
  const [firstName, setFirstName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!open) {
      setPassword('');
      setError('');
      setMessage('');
    }
  }, [open]);

  if (!open) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!supabase) {
      setError('Supabase is not configured in this environment.');
      return;
    }
    setError('');
    setMessage('');
    setLoading(true);
    try {
      if (mode === 'signup') {
        const { data, error: err } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: window.location.origin,
            data: { first_name: firstName.trim() },
          },
        });
        if (err) throw err;
        if (data?.session?.user) {
          onAuthSuccess?.(data.session.user);
          onClose();
        } else {
          setMessage('Account created! Check your email to confirm your account, then sign in.');
          setMode('signin');
        }
      } else {
        const { data, error: err } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (err) throw err;
        if (data?.user) {
          onAuthSuccess?.(data.user);
          onClose();
        }
      }
    } catch (err) {
      setError(err?.message || 'Could not authenticate. Please check your details and try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    if (!supabase) return;
    const cleanEmail = email.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setError('Enter your email address above first, then tap Forgot password.');
      return;
    }
    setLoading(true);
    setError('');
    setMessage('');
    try {
      const { error: err } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
        redirectTo: window.location.origin,
      });
      if (err) throw err;
      setMessage('Password reset email sent. Check your inbox (and spam folder).');
    } catch (err) {
      setError(err?.message || 'Could not send reset email right now.');
    } finally {
      setLoading(false);
    }
  };

  const handleSignOut = async () => {
    if (!supabase) return;
    setLoading(true);
    setError('');
    try {
      await supabase.auth.signOut();
      clearLocalSessionData();
      onAuthSuccess?.(null);
      onClose();
    } catch {
      setError('Could not sign out right now. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="drawer-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label="Passmark Account">
      <div className="drawer-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <div className="sheet-handle-wrap" aria-hidden="true">
            <span className="sheet-handle" />
          </div>
          <div className="sheet-title-row">
            <div className="sheet-title-group">
              <ShieldCheck size={18} color="#1b6b4a" />
              <strong className="sheet-title">{user ? 'Your Account' : 'Sync Your Progress'}</strong>
            </div>
            <button type="button" className="pill-btn" onClick={onClose} aria-label="Close account modal">
              <X size={16} /> Close
            </button>
          </div>
        </div>

        <div className="sheet-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {user ? (
            <>
              <div
                style={{
                  background: '#f0f7f4',
                  border: '1px solid rgba(27,107,74,0.2)',
                  borderRadius: 12,
                  padding: '14px 16px',
                  fontSize: '0.9rem',
                  color: '#1f2933',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 6 }}>
                  <div style={{ fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.06em', color: '#1b6b4a', fontWeight: 700 }}>
                    Signed In &amp; Syncing
                  </div>
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      fontSize: '0.72rem',
                      fontWeight: 700,
                      padding: '2px 8px',
                      borderRadius: 999,
                      background: hasProAccess ? '#1b6b4a' : 'rgba(20,23,21,0.08)',
                      color: hasProAccess ? '#ffffff' : 'var(--text-muted)',
                    }}
                  >
                    {hasProAccess && <Crown size={11} aria-hidden="true" />}
                    {hasProAccess ? (isAdmin ? 'Admin Pro' : 'Pro Active') : 'Free Plan'}
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Mail size={15} color="#1b6b4a" />
                  <span>{user.email}</span>
                </div>
                {hasProAccess && activeSub?.expires_at && (
                  <div style={{ marginTop: 6, fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                    {activeSub.plan === 'season' ? 'Exam Season Pass' : 'Monthly Pass'} active until{' '}
                    {new Date(activeSub.expires_at).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' })}
                  </div>
                )}
              </div>
              <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                Your study streak, exam scores, and progress are safely tied to your private Passmark account across devices.
              </p>
              <button type="button" className="secondary-btn" onClick={handleSignOut} disabled={loading} style={{ width: '100%' }}>
                <LogOut size={15} /> {loading ? 'Signing out...' : 'Sign Out'}
              </button>
            </>
          ) : (
            <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className={mode === 'signin' ? 'primary-btn' : 'secondary-btn'}
                  style={{ flex: 1, padding: '10px 12px', fontSize: '0.84rem' }}
                  onClick={() => {
                    setMode('signin');
                    setError('');
                  }}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  className={mode === 'signup' ? 'primary-btn' : 'secondary-btn'}
                  style={{ flex: 1, padding: '10px 12px', fontSize: '0.84rem' }}
                  onClick={() => {
                    setMode('signup');
                    setError('');
                  }}
                >
                  Create Account
                </button>
              </div>

              <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                Save your streak, mock scores, and Pro pass safely across any phone or laptop.
              </p>

              {mode === 'signup' && (
                <div>
                  <label className="section-label" htmlFor="auth-fname" style={{ display: 'block', marginBottom: 5 }}>
                    First Name
                  </label>
                  <input
                    id="auth-fname"
                    type="text"
                    className="chat-input"
                    style={{ width: '100%' }}
                    placeholder="e.g. Chidi"
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    required
                  />
                </div>
              )}

              <div>
                <label className="section-label" htmlFor="auth-email" style={{ display: 'block', marginBottom: 5 }}>
                  Email Address
                </label>
                <input
                  id="auth-email"
                  type="email"
                  className="chat-input"
                  style={{ width: '100%' }}
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>

              <div>
                <label className="section-label" htmlFor="auth-pass" style={{ display: 'block', marginBottom: 5 }}>
                  Password
                </label>
                <input
                  id="auth-pass"
                  type="password"
                  className="chat-input"
                  style={{ width: '100%' }}
                  placeholder={mode === 'signup' ? 'Minimum 6 characters' : 'Your password'}
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>

              {error && (
                <div style={{ fontSize: '0.82rem', color: '#b83b3b', background: '#fef2f2', padding: '9px 12px', borderRadius: 10 }}>
                  {error}
                </div>
              )}
              {message && (
                <div style={{ fontSize: '0.82rem', color: '#1b6b4a', background: '#f0f7f4', padding: '9px 12px', borderRadius: 10 }}>
                  {message}
                </div>
              )}

              <button type="submit" className="primary-btn" style={{ width: '100%', marginTop: 2 }} disabled={loading}>
                {loading ? 'Please wait...' : mode === 'signup' ? 'Create Free Account' : 'Sign In'}
              </button>
              {mode === 'signin' && (
                <button
                  type="button"
                  onClick={handleForgotPassword}
                  disabled={loading}
                  style={{
                    minHeight: 38,
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    color: 'var(--text-muted)',
                    textDecoration: 'underline',
                    alignSelf: 'center',
                  }}
                >
                  Forgot password?
                </button>
              )}
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
