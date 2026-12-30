import React, { useState } from 'react';
import { LogOut, Mail, ShieldCheck, X } from 'lucide-react';
import { supabase } from '../utils/supabaseClient.js';
import { clearLocalSessionData } from '../utils/storage.js';

export default function AuthModal({ open, onClose, user, onAuthSuccess }) {
  const [mode, setMode] = useState('signin'); // 'signin' | 'signup'
  const [firstName, setFirstName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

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

  const handleGoogleSignIn = async () => {
    if (!supabase) {
      setError('Supabase is not configured in this environment.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const { error: err } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: window.location.origin,
        },
      });
      if (err) throw err;
    } catch (err) {
      setError(err?.message || 'Could not start Google sign-in.');
      setLoading(false);
    }
  };

  const handleSignOut = async () => {
    if (!supabase) return;
    setLoading(true);
    await supabase.auth.signOut();
    clearLocalSessionData();
    setLoading(false);
    onAuthSuccess?.(null);
    onClose();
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
                <div style={{ fontSize: '0.74rem', textTransform: 'uppercase', letterSpacing: '0.06em', color: '#1b6b4a', fontWeight: 700, marginBottom: 4 }}>
                  Signed In &amp; Syncing
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Mail size={15} color="#1b6b4a" />
                  <span>{user.email}</span>
                </div>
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

              <button
                type="button"
                className="secondary-btn"
                onClick={handleGoogleSignIn}
                disabled={loading}
                style={{ width: '100%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 10 }}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                  <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"/>
                  <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"/>
                  <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"/>
                  <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"/>
                </svg>
                Continue with Google
              </button>

              <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: 'var(--text-muted)', fontSize: '0.75rem', margin: '2px 0' }}>
                <span style={{ flex: 1, height: 1, background: 'rgba(0,0,0,0.1)' }} />
                <span>or with email</span>
                <span style={{ flex: 1, height: 1, background: 'rgba(0,0,0,0.1)' }} />
              </div>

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
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
