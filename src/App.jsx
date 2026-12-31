import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Bot,
  Calculator,
  CalendarDays,
  CheckCircle2,
  Clock,
  Crown,
  Flag,
  Flame,
  Grid3X3,
  Lightbulb,
  Lock,
  MoreHorizontal,
  RotateCcw,
  Settings2,
  ShieldCheck,
  Sparkles,
  User,
  Wrench,
  X,
} from 'lucide-react';
import MathText from './components/MathText.jsx';
import TutorDrawer from './components/TutorDrawer.jsx';
import StudyAssistantDrawer from './components/StudyAssistantDrawer.jsx';
import StudyCalendarView from './components/StudyCalendarView.jsx';
import ParentSnapshotModal from './components/ParentSnapshotModal.jsx';
import ParentReportView from './components/ParentReportView.jsx';
import CalculatorModal from './components/CalculatorModal.jsx';
import QuestionGridDrawer from './components/QuestionGridDrawer.jsx';
import OnboardingModal from './components/OnboardingModal.jsx';
import PricingModal from './components/PricingModal.jsx';
import AuthModal from './components/AuthModal.jsx';
import AdminModal from './components/AdminModal.jsx';
import { supabase } from './utils/supabaseClient.js';
import { fetchActiveSubscription, fetchSupabaseProfile, syncProfileStats } from './utils/supabaseSync.js';
import {
  FREE_DAILY_AI_PROMPTS,
  FREE_DAILY_QUESTIONS,
  FREE_DAILY_THEORY,
  clearActiveSession,
  fetchCloudSync,
  getAiUsageToday,
  getTheoryUsageToday,
  incrementAiUsage,
  incrementTheoryUsage,
  clearLocalSessionData,
  clearProfile,
  loadActiveSession,
  loadProfile,
  loadProgress,
  recordQuestionAttempt,
  recordSessionResult,
  resetProgress,
  saveActiveSession,
  saveProfile,
} from './utils/storage.js';

const EXAMS = [
  {
    id: 'jamb',
    name: 'JAMB (UTME)',
    badge: 'CBT · Scored /400',
    desc: '180 MCQs across 4 subjects. Target 200+ for university admission.',
  },
  {
    id: 'waec',
    name: 'WAEC (WASSCE)',
    badge: 'Objective + Theory · A1–F9',
    desc: 'Aim for A1–C6 Credits (50%+) in your core & track subjects.',
  },
  {
    id: 'neco',
    name: 'NECO (SSCE)',
    badge: 'Objective + Theory · A1–F9',
    desc: 'Practice Paper I & II with instant marking-scheme coaching.',
  },
];

export default function App() {
  const [parentReportCode, setParentReportCode] = useState(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('parent') || '';
  });
  const [screen, setScreen] = useState('home'); // 'home' | 'subjects' | 'study' | 'verdict'
  const [selectedExam, setSelectedExam] = useState(null);
  const [selectedSubject, setSelectedSubject] = useState(null);
  const [studyMode, setStudyMode] = useState('practice'); // 'practice' | 'exam'
  const [paperType, setPaperType] = useState('mcq'); // 'mcq' | 'theory'
  const [questionCountMode, setQuestionCountMode] = useState('10'); // '10' | '20' | 'full'
  const [toast, setToast] = useState('');
  const submittingFinishRef = useRef(false);
  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? '' : prev));
    }, 4500);
  };

  const [subjectsCatalog, setSubjectsCatalog] = useState([]);
  const [health, setHealth] = useState(null);
  const [progress, setProgress] = useState(() => loadProgress());

  const [questions, setQuestions] = useState([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState({}); // { [questionId]: 'A' | ... }
  const [revealed, setRevealed] = useState({}); // { [questionId]: true }
  const [showHint, setShowHint] = useState(false);

  const [theoryText, setTheoryText] = useState('');
  const [theoryGrade, setTheoryGrade] = useState(null);
  const [gradingTheory, setGradingTheory] = useState(false);

  const [verdict, setVerdict] = useState(null);
  const [loadingQuestions, setLoadingQuestions] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);

  const [tutorOpen, setTutorOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [parentOpen, setParentOpen] = useState(false);
  const [profile, setProfile] = useState(() => loadProfile());
  const [onboardingOpen, setOnboardingOpen] = useState(() => !loadProfile());
  const [pricingOpen, setPricingOpen] = useState(false);
  const [proWelcomeOpen, setProWelcomeOpen] = useState(false);
  const [pricingReason, setPricingReason] = useState('');
  const [authOpen, setAuthOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [authUser, setAuthUser] = useState(null);
  const [activeSub, setActiveSub] = useState(null);
  const [serverUsage, setServerUsage] = useState(null); // { mcqCount, theoryCount, aiCount }
  const [aiUsedToday, setAiUsedToday] = useState(() => getAiUsageToday());
  const [hintNudgeActive, setHintNudgeActive] = useState(false);
  const [hintNudgeDismissed, setHintNudgeDismissed] = useState({});
  const isAdmin = (authUser?.email || '').trim().toLowerCase() === 'edohoeketio@gmail.com';
  const hasProAccess =
    isAdmin ||
    Boolean(activeSub && (!activeSub.expires_at || new Date(activeSub.expires_at).getTime() > Date.now()));
  const effectiveMcqUsed = serverUsage ? serverUsage.mcqCount : progress.todayCount;
  const effectiveTheoryUsed = serverUsage ? serverUsage.theoryCount : getTheoryUsageToday();
  const effectiveAiUsed = serverUsage ? serverUsage.aiCount : aiUsedToday;
  const aiRemaining = hasProAccess ? Infinity : Math.max(0, FREE_DAILY_AI_PROMPTS - effectiveAiUsed);

  const fetchServerUsage = async () => {
    if (!supabase) return;
    try {
      const { data: sess } = await supabase.auth.getSession();
      const token = sess?.session?.access_token;
      if (!token) {
        setServerUsage(null);
        return;
      }
      const res = await fetch('/api/usage/today', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const d = await res.json();
        setServerUsage({
          mcqCount: Number(d.mcqCount) || 0,
          theoryCount: Number(d.theoryCount) || 0,
          aiCount: Number(d.aiCount) || 0,
        });
      }
    } catch {
      // non-blocking fallback to localStorage counters
    }
  };

  const consumeServerUsage = async (kind) => {
    if (!supabase || !authUser) return true;
    try {
      const { data: sess } = await supabase.auth.getSession();
      const token = sess?.session?.access_token;
      if (!token) return true;
      const res = await fetch('/api/usage/consume', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ kind }),
      });
      const data = await res.json();
      if (typeof data.mcqCount === 'number') {
        setServerUsage({
          mcqCount: data.mcqCount,
          theoryCount: data.theoryCount,
          aiCount: data.aiCount,
        });
      }
      if (res.status === 402 || data?.blocked) {
        return false;
      }
      return true;
    } catch {
      return true;
    }
  };

  const openPaywall = (reason = '') => {
    setPricingReason(reason);
    setPricingOpen(true);
  };
  const checkAiQuota = (label = 'Study Coach') => {
    if (hasProAccess) return true;
    if (effectiveAiUsed >= FREE_DAILY_AI_PROMPTS) {
      openPaywall(`You used both free ${label} follow-ups today. Your free explanations and hints stay open, and 2 new prompts unlock tomorrow. Upgrade for unlimited coaching.`);
      return false;
    }
    const nextUsed = incrementAiUsage();
    setAiUsedToday(nextUsed);
    if (authUser) {
      consumeServerUsage('ai').then((ok) => {
        if (!ok) {
          openPaywall(`You used both free ${label} follow-ups today. Upgrade to Passmark Pro for unlimited coaching.`);
        }
      });
    }
    return true;
  };
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const menuRef = useRef(null);
  const feedbackRef = useRef(null);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => {
      const u = data?.session?.user || null;
      setAuthUser(u);
      if (u) {
        fetchActiveSubscription(u.id).then((sub) => setActiveSub(sub));
        fetchServerUsage();
        fetchSupabaseProfile(u.id).then((row) => {
          if (row?.first_name) {
            const next = {
              firstName: row.first_name,
              targetExam: row.target_exam || 'jamb',
              targetScore: row.target_score || 250,
              examYear: row.exam_year || '2027',
              email: u.email,
            };
            saveProfile(next);
            setProfile(next);
          }
        });
      }
    });
    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      const nextUser = session?.user || null;
      setAuthUser(nextUser);
      if (nextUser?.id) {
        fetchActiveSubscription(nextUser.id).then((sub) => setActiveSub(sub));
        fetchServerUsage();
      } else {
        setActiveSub(null);
        setServerUsage(null);
        if (event === 'SIGNED_OUT') {
          clearLocalSessionData();
          setProfile(null);
          setProgress(loadProgress());
        }
      }
    });
    return () => listener?.subscription?.unsubscribe();
  }, []);

  useEffect(() => {
    if (!authUser?.id) return;
    syncProfileStats(authUser.id, progress, profile);
  }, [authUser?.id, progress.totalAnswered, progress.streak, profile?.firstName]);

  useEffect(() => {
    const goOnline = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  const [lightboxUrl, setLightboxUrl] = useState('');
  const [flagged, setFlagged] = useState({});
  const [savedSession, setSavedSession] = useState(() => loadActiveSession());
  const [gridOpen, setGridOpen] = useState(false);
  const [calcOpen, setCalcOpen] = useState(false);
  const [mockSetupOpen, setMockSetupOpen] = useState(false);
  const [mockElectives, setMockElectives] = useState(['mathematics', 'economics', 'government']);
  const [mockSections, setMockSections] = useState([]);

  // Close Home menu popover on outside click
  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [menuOpen]);

  // Global Escape handler for modals, drawers, and menu popover
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key !== 'Escape') return;
      if (menuOpen) setMenuOpen(false);
      else if (lightboxUrl) setLightboxUrl('');
      else if (proWelcomeOpen) setProWelcomeOpen(false);
      else if (tutorOpen) setTutorOpen(false);
      else if (assistantOpen) setAssistantOpen(false);
      else if (parentOpen) setParentOpen(false);
      else if (calcOpen) setCalcOpen(false);
      else if (gridOpen) setGridOpen(false);
      else if (pricingOpen) setPricingOpen(false);
      else if (authOpen) setAuthOpen(false);
      else if (adminOpen) setAdminOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [menuOpen, lightboxUrl, proWelcomeOpen, tutorOpen, assistantOpen, parentOpen, calcOpen, gridOpen, pricingOpen, authOpen, adminOpen]);

  useEffect(() => {
    fetch('/api/subjects')
      .then((r) => r.json())
      .then((d) => setSubjectsCatalog(d.subjects || []))
      .catch(() => {});

    fetch('/api/health')
      .then((r) => r.json())
      .then((d) => setHealth(d))
      .catch(() => {});

    fetchCloudSync().then((synced) => {
      if (synced?.progress) setProgress(synced.progress);
    });

    // Auto-verify returning Paystack checkout (?payment_ref=PM_...)
    const params = new URLSearchParams(window.location.search);
    const ref = params.get('payment_ref') || params.get('reference') || params.get('trxref');
    if (ref && ref.startsWith('PM_')) {
      showToast('Confirming your Paystack payment...');
      fetch(`/api/payments/verify?reference=${encodeURIComponent(ref)}`)
        .then((r) => r.json())
        .then((d) => {
          if (d?.ok && d?.subscription) {
            setActiveSub(d.subscription);
            setProWelcomeOpen(true);
            window.history.replaceState({}, '', window.location.pathname);
          } else {
            showToast(d?.error || 'Payment not confirmed yet. Tap "Already paid?" in Pro if you were charged.');
          }
        })
        .catch(() => {
          showToast('Could not confirm payment right now. Tap "Already paid?" in Pro.');
        });
    }
  }, []);

  // Re-check Pro status & quotas when student returns to the tab (e.g. after parent pays)
  useEffect(() => {
    if (!authUser?.id) return;
    const onFocus = () => {
      fetchActiveSubscription(authUser.id).then((sub) => setActiveSub(sub));
      fetchServerUsage();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [authUser?.id]);

  // Automatically disconnect Pro in real time if an open tab crosses expires_at
  useEffect(() => {
    if (!activeSub?.expires_at || isAdmin) return;
    const msLeft = new Date(activeSub.expires_at).getTime() - Date.now();
    if (msLeft <= 0) {
      setActiveSub(null);
      showToast('Your Passmark Pro plan has expired. Renew anytime to keep unlimited access.');
      return;
    }
    const maxDelay = 2_147_000_000; // safe 32-bit setTimeout cap (~24.8 days)
    if (msLeft > maxDelay) return;
    const timer = setTimeout(() => {
      setActiveSub(null);
      showToast('Your Passmark Pro plan has expired. Renew anytime to keep unlimited access.');
    }, msLeft);
    return () => clearTimeout(timer);
  }, [activeSub?.expires_at, isAdmin]);

  // Refresh latest cloud progress whenever Parent Snapshot opens
  useEffect(() => {
    if (!parentOpen) return;
    fetchCloudSync().then((synced) => {
      if (synced?.progress) setProgress(synced.progress);
    });
  }, [parentOpen]);

  // Optional calm countdown in Exam Simulation Mode (auto-submits when time runs out)
  useEffect(() => {
    if (screen !== 'study' || studyMode !== 'exam') return;
    if (secondsLeft <= 0) {
      if (questions.length > 0) finishSession();
      return;
    }
    const id = setInterval(() => {
      setSecondsLeft((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => clearInterval(id);
  }, [screen, studyMode, secondsLeft, questions.length]);

  // Automatically save in-progress study session so students can resume right where they stopped
  useEffect(() => {
    if (screen !== 'study' || !questions.length || !selectedSubject) return;
    const snapshot = {
      selectedExam,
      selectedSubject,
      studyMode,
      paperType,
      questions,
      currentIndex,
      answers,
      revealed,
      flagged,
      secondsLeft,
      mockSections,
    };
    saveActiveSession(snapshot);
    setSavedSession(snapshot);
  }, [screen, selectedExam, selectedSubject, studyMode, paperType, questions, currentIndex, answers, revealed, flagged, secondsLeft, mockSections]);

  const handleResumeSession = () => {
    const s = savedSession || loadActiveSession();
    if (!s?.questions?.length) return;
    setSelectedExam(s.selectedExam || 'jamb');
    setSelectedSubject(s.selectedSubject);
    setStudyMode(s.studyMode || 'practice');
    setPaperType(s.paperType || 'mcq');
    setQuestions(s.questions);
    setCurrentIndex(Math.min(s.currentIndex || 0, s.questions.length - 1));
    setAnswers(s.answers || {});
    setRevealed(s.revealed || {});
    setFlagged(s.flagged || {});
    setSecondsLeft(Number(s.secondsLeft) || 0);
    setMockSections(s.mockSections || []);
    setShowHint(false);
    setTheoryText('');
    setTheoryGrade(null);
    setVerdict(null);
    setScreen('study');
  };

  const handleDiscardSavedSession = () => {
    clearActiveSession();
    setSavedSession(null);
  };

  // Real JAMB CBT Keyboard Shortcuts (A-D select, N/Right next, P/Left prev, R flag, S submit)
  useEffect(() => {
    if (screen !== 'study' || tutorOpen || assistantOpen || parentOpen || calcOpen || gridOpen || pricingOpen) return;
    const onKeyDown = (e) => {
      const tag = (e.target?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key.toUpperCase();
      const q = questions[currentIndex];
      if (!q) return;

      if (q.type !== 'theory' && ['A', 'B', 'C', 'D'].includes(key)) {
        e.preventDefault();
        handleSelectOption(key);
      } else if (key === 'N' || e.key === 'ArrowRight') {
        e.preventDefault();
        if (studyMode === 'exam' || revealed[q.id]) handleNext();
      } else if (key === 'P' || e.key === 'ArrowLeft') {
        e.preventDefault();
        setCurrentIndex((i) => Math.max(0, i - 1));
        setShowHint(false);
      } else if (key === 'R') {
        e.preventDefault();
        toggleFlagCurrent();
      } else if (key === 'S' && studyMode === 'exam') {
        e.preventDefault();
        const unanswered = questions.length - Object.keys(answers).length;
        if (unanswered === 0 || window.confirm(`You have ${unanswered} unanswered question(s). Submit exam now?`)) {
          finishSession();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [screen, studyMode, currentIndex, questions, answers, revealed, tutorOpen, assistantOpen, parentOpen, calcOpen, gridOpen, pricingOpen]);

  const startSubjectSession = async (subjectObj, forcedType = null, forcedExam = null) => {
    const examToUse = forcedExam || selectedExam || 'jamb';
    const qType = examToUse === 'jamb' ? 'mcq' : forcedType || paperType;

    if (!hasProAccess) {
      if (qType === 'theory' && effectiveTheoryUsed >= FREE_DAILY_THEORY) {
        openPaywall(`You've used your ${FREE_DAILY_THEORY} free WAEC/NECO theory answers for today. Upgrade to Passmark Pro for unlimited AI marking.`);
        return;
      }
      if (qType !== 'theory' && effectiveMcqUsed >= FREE_DAILY_QUESTIONS) {
        openPaywall(`You've finished your ${FREE_DAILY_QUESTIONS} free practice questions for today. Upgrade to Passmark Pro for unlimited daily practice.`);
        return;
      }
    }

    setSelectedExam(examToUse);
    setPaperType(qType);
    setSelectedSubject(subjectObj);
    setMockSections([]);
    setFlagged({});
    setLoadingQuestions(true);
    setAnswers({});
    setRevealed({});
    setShowHint(false);
    setTheoryText('');
    setTheoryGrade(null);
    setCurrentIndex(0);
    setVerdict(null);

    const resolvedLimit =
      qType === 'theory'
        ? hasProAccess
          ? 4
          : Math.max(1, FREE_DAILY_THEORY - effectiveTheoryUsed)
        : !hasProAccess
          ? Math.max(1, FREE_DAILY_QUESTIONS - effectiveMcqUsed)
          : questionCountMode === 'full'
            ? examToUse === 'jamb' && subjectObj.slug === 'english'
              ? 60
              : 40
            : Number(questionCountMode) || 20;

    try {
      const res = await fetch(
        `/api/questions?exam=${encodeURIComponent(examToUse)}&subject=${encodeURIComponent(subjectObj.slug)}&type=${encodeURIComponent(qType)}&limit=${resolvedLimit}`
      );
      if (!res.ok) throw new Error('Could not load questions');
      const data = await res.json();
      const qs = data.questions || [];
      if (qs.length === 0) {
        showToast('No questions found for this set yet. Please try another subject.');
        return;
      }
      setQuestions(qs);
      setSecondsLeft(studyMode === 'exam' ? Math.max(120, qs.length * 40) : 0);
      setScreen('study');
    } catch {
      showToast('Could not load questions right now. Check your connection and try again.');
    } finally {
      setLoadingQuestions(false);
    }
  };

  const startJambFullMock = async () => {
    if (!hasProAccess) {
      openPaywall('Full 4-Subject JAMB Mock (180 Qs, 2-hour timer, scored /400) is a Passmark Pro feature.');
      return;
    }
    const chosenSlugs = ['english', ...mockElectives.slice(0, 3)];
    setSelectedExam('jamb');
    setPaperType('mcq');
    setStudyMode('exam');
    setSelectedSubject({ slug: 'jamb-mock', name: 'Full 4-Subject JAMB Mock' });
    setLoadingQuestions(true);
    setAnswers({});
    setRevealed({});
    setFlagged({});
    setShowHint(false);
    setTheoryText('');
    setTheoryGrade(null);
    setCurrentIndex(0);
    setVerdict(null);

    try {
      const results = await Promise.all(
        chosenSlugs.map((slug, idx) =>
          fetch(`/api/questions?exam=jamb&subject=${encodeURIComponent(slug)}&type=mcq&limit=${idx === 0 ? 60 : 40}`)
            .then((r) => r.json())
            .then((d) => ({ slug, questions: d.questions || [] }))
        )
      );

      const combined = [];
      const sections = [];
      for (const part of results) {
        const subjMeta = subjectsCatalog.find((s) => s.slug === part.slug);
        const startIndex = combined.length;
        combined.push(...part.questions);
        sections.push({
          slug: part.slug,
          name: subjMeta?.name || part.slug,
          startIndex,
          count: part.questions.length,
        });
      }

      setQuestions(combined);
      setMockSections(sections);
      setMockSetupOpen(false);
      setSecondsLeft(7200); // Real JAMB UTME 2 hours (120 minutes)
      setScreen('study');
    } finally {
      setLoadingQuestions(false);
    }
  };

  const toggleMockElective = (slug) => {
    setMockElectives((prev) => {
      if (prev.includes(slug)) return prev.filter((s) => s !== slug);
      if (prev.length >= 3) return [...prev.slice(1), slug];
      return [...prev, slug];
    });
  };

  const toggleFlagCurrent = () => {
    if (!currentQuestion) return;
    setFlagged((prev) => ({ ...prev, [currentQuestion.id]: !prev[currentQuestion.id] }));
  };

  const startQuickFix = () => {
    const missed = progress.missedQuestions || [];
    if (missed.length === 0) return;
    setSelectedExam(missed[0].exam || 'jamb');
    setSelectedSubject({ slug: 'quick-fix', name: 'Quick Fix Review' });
    setStudyMode('practice');
    setMockSections([]);
    setFlagged({});
    setQuestions(missed.slice(0, 8));
    setAnswers({});
    setRevealed({});
    setShowHint(false);
    setTheoryText('');
    setTheoryGrade(null);
    setCurrentIndex(0);
    setVerdict(null);
    setScreen('study');
  };

  const startSessionMissedReview = () => {
    if (!verdict?.sessionMissed?.length) return;
    setStudyMode('practice');
    setQuestions(verdict.sessionMissed);
    setAnswers({});
    setRevealed({});
    setShowHint(false);
    setTheoryText('');
    setTheoryGrade(null);
    setCurrentIndex(0);
    setVerdict(null);
    setScreen('study');
  };

  const currentQuestion = questions[currentIndex];

  const handleSelectOption = (letter) => {
    if (!currentQuestion) return;
    if (studyMode === 'practice' && revealed[currentQuestion.id]) return;
    if (!hasProAccess && selectedSubject?.slug !== 'quick-fix' && effectiveMcqUsed >= FREE_DAILY_QUESTIONS) {
      openPaywall(`You've hit your ${FREE_DAILY_QUESTIONS} free questions for today. Upgrade to Passmark Pro to keep going.`);
      return;
    }

    setAnswers((prev) => ({ ...prev, [currentQuestion.id]: letter }));

    if (studyMode === 'practice') {
      setRevealed((prev) => ({ ...prev, [currentQuestion.id]: true }));
      const isCorrect = letter === currentQuestion.correctAnswer;
      const updated = recordQuestionAttempt(currentQuestion, isCorrect);
      setProgress(updated);
      if (!hasProAccess && authUser && selectedSubject?.slug !== 'quick-fix') {
        consumeServerUsage('mcq');
      }
    }
  };

  const handleGradeTheory = async () => {
    if (!currentQuestion) return;
    if (!hasProAccess && effectiveTheoryUsed >= FREE_DAILY_THEORY) {
      openPaywall(`You've used your ${FREE_DAILY_THEORY} free WAEC/NECO theory answers for today. Upgrade to Passmark Pro for unlimited AI marking.`);
      return;
    }
    setGradingTheory(true);
    try {
      const res = await fetch('/api/tutor/grade-theory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: currentQuestion, studentAnswer: theoryText }),
      });
      if (!res.ok) throw new Error('Grading failed');
      const data = await res.json();
      if (typeof data.score !== 'number') throw new Error('Invalid grade response');
      setTheoryGrade(data);
      if (!hasProAccess) {
        incrementTheoryUsage();
        if (authUser) consumeServerUsage('theory');
      }
      const isCredit = data.score >= Math.ceil((data.maxMarks || 6) * 0.5);
      const updated = recordQuestionAttempt(currentQuestion, isCredit);
      setProgress(updated);
    } catch {
      showToast('Could not grade your answer right now. Please try again.');
    } finally {
      setGradingTheory(false);
    }
  };

  const finishSession = async () => {
    if (submittingFinishRef.current) return;
    submittingFinishRef.current = true;
    try {
    let correctCount = 0;
    const mcqQuestions = questions.filter((q) => q.type !== 'theory');
    const sessionMissed = [];

    if (studyMode === 'exam') {
      for (const q of mcqQuestions) {
        const isCorrect = answers[q.id] === q.correctAnswer;
        if (isCorrect) correctCount += 1;
        else sessionMissed.push(q);
        recordQuestionAttempt(q, isCorrect);
      }
      setProgress(loadProgress());
    } else {
      for (const q of mcqQuestions) {
        if (answers[q.id] === q.correctAnswer) correctCount += 1;
        else sessionMissed.push(q);
      }
    }

    const totalCount = Math.max(1, mcqQuestions.length);
    let graded;

    if (mockSections.length > 0) {
      const subjectScores = mockSections.map((sec) => {
        const slice = questions.slice(sec.startIndex, sec.startIndex + sec.count);
        const secCorrect = slice.filter((q) => answers[q.id] === q.correctAnswer).length;
        const secScore = Math.round((secCorrect / Math.max(1, slice.length)) * 100);
        return { name: sec.name, correct: secCorrect, total: slice.length, score: secScore };
      });
      const totalJambScore = subjectScores.reduce((acc, s) => acc + s.score, 0);
      const passedForUni = totalJambScore >= 150;
      const label =
        totalJambScore >= 250
          ? 'Competitive University Pace'
          : totalJambScore >= 200
            ? 'Solid University Pace'
            : totalJambScore >= 150
              ? 'National Minimum Floor'
              : 'Below University Cut-Off';
      graded = {
        exam: 'jamb',
        projectedScore: totalJambScore,
        percentage: Math.round((totalJambScore / 400) * 100),
        passedForUni,
        label,
        verdict: `${totalJambScore}/400 total across 4 subjects (${correctCount}/${totalCount} questions right).`,
        subjectScores,
      };
    } else {
      const res = await fetch('/api/grade-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          exam: selectedExam,
          correctCount,
          totalCount,
        }),
      });
      graded = await res.json();
    }
    setVerdict({
      ...graded,
      correctCount,
      missedCount: sessionMissed.length,
      totalCount: mcqQuestions.length,
      sessionMissed,
    });
    const updated = recordSessionResult({
      ...graded,
      subject: selectedSubject?.slug,
      subjectLabel: selectedSubject?.name,
    });
    setProgress(updated);
    clearActiveSession();
    setSavedSession(null);
    setScreen('verdict');
    } finally {
      submittingFinishRef.current = false;
    }
  };

  const handleNext = () => {
    if (currentIndex < questions.length - 1) {
      setCurrentIndex((i) => i + 1);
      setShowHint(false);
      setTheoryText('');
      setTheoryGrade(null);
    } else if (currentQuestion?.type === 'theory') {
      setScreen('home');
    } else {
      finishSession();
    }
  };

  const formatTimer = (sec) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  const getQuestionInstruction = (q) => {
    if (!q) return '';
    if (q.instruction) return q.instruction;
    if (q.type === 'theory') {
      return 'Write a clear, well-structured answer covering all key points.';
    }
    const topic = String(q.topic || '').toLowerCase();
    const text = String(q.question || '').trim();

    if (topic.includes('opposite') || topic.includes('antonym')) {
      return 'Choose the option opposite in meaning to the highlighted word or phrase.';
    }
    if (topic.includes('nearest') || topic.includes('synonym')) {
      return 'Choose the option nearest in meaning to the highlighted word or phrase.';
    }
    if (topic.includes('oral') || topic.includes('stress') || topic.includes('vowel') || topic.includes('consonant')) {
      return 'Choose the option that has the same sound or stress pattern as required.';
    }
    if (text.includes('____') || text.includes('...')) {
      return 'Choose the option that best completes the gap(s) in the sentence.';
    }
    if (
      q.subject === 'english' &&
      !text.endsWith('?') &&
      !text.toLowerCase().startsWith('choose') &&
      !text.toLowerCase().startsWith('which') &&
      !text.toLowerCase().startsWith('what') &&
      !text.toLowerCase().startsWith('identify')
    ) {
      return 'Choose the interpretation that best explains the sentence below.';
    }
    return 'Select the correct option (A–D).';
  };

  const goalPct = Math.min(100, Math.round((progress.todayCount / progress.dailyGoal) * 100));
  const goalReached = goalPct >= 100;
  const remainingGoal = Math.max(0, progress.dailyGoal - progress.todayCount);

  const coreSubjects = subjectsCatalog.filter((s) => s.track === 'Core');
  const electiveSubjects = subjectsCatalog.filter((s) => s.track !== 'Core');

  // Pick a subtle recommended next subject prioritizing the student's chosen targetExam
  const primaryExam = profile?.targetExam || 'jamb';
  const orderedExams = [
    ...EXAMS.filter((e) => e.id === primaryExam),
    ...EXAMS.filter((e) => e.id !== primaryExam),
  ];
  const recentSlugs = new Set((progress.sessions || []).slice(0, 2).map((s) => s.subject));
  const examMatchedSubjects = subjectsCatalog.filter((s) => s.exams?.includes(primaryExam));
  const recommendedPool = examMatchedSubjects.length > 0 ? examMatchedSubjects : subjectsCatalog;
  const recommendedSubject =
    recommendedPool.find((s) => !recentSlugs.has(s.slug)) || recommendedPool[0] || null;
  const recommendedExam = recommendedSubject?.exams?.includes(primaryExam)
    ? primaryExam
    : recommendedSubject?.exams?.[0] || primaryExam;

  const isPracticeRevealed = Boolean(
    currentQuestion && studyMode === 'practice' && revealed[currentQuestion.id]
  );

  // Smoothly keep revealed feedback visible above the sticky bottom bar on mobile
  useEffect(() => {
    if (!isPracticeRevealed && !theoryGrade) return;
    const timer = setTimeout(() => {
      feedbackRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 60);
    return () => clearTimeout(timer);
  }, [isPracticeRevealed, theoryGrade, currentIndex]);

  // Calm idle-time Hint Nudge (Practice Mode ONLY, never Exam Mode)
  useEffect(() => {
    setHintNudgeActive(false);
    const q = questions[currentIndex];
    const overlayOpen = tutorOpen || assistantOpen || parentOpen || calcOpen || gridOpen || pricingOpen || authOpen || adminOpen;
    if (
      screen !== 'study' ||
      studyMode !== 'practice' ||
      !q ||
      !q.hint ||
      revealed[q.id] ||
      theoryGrade ||
      showHint ||
      hintNudgeDismissed[q.id] ||
      overlayOpen
    ) {
      return;
    }
    if (q.type === 'theory' && theoryText.trim().length >= 15) return;

    const slug = String(q.subject || '').toLowerCase();
    const isCalc =
      ['mathematics', 'further-mathematics', 'physics', 'chemistry', 'accounting', 'financial-accounting'].includes(slug) ||
      /[=×÷^]|\\frac|\d+\s*[+\-*/]\s*\d+/.test(String(q.question || ''));
    const delayMs = q.type === 'theory' ? 60000 : isCalc ? 55000 : 35000;

    const id = setTimeout(() => {
      if (typeof document === 'undefined' || !document.hidden) {
        setHintNudgeActive(true);
      }
    }, delayMs);
    return () => clearTimeout(id);
  }, [
    screen,
    studyMode,
    currentIndex,
    questions,
    revealed,
    theoryGrade,
    theoryText,
    showHint,
    hintNudgeDismissed,
    tutorOpen,
    assistantOpen,
    parentOpen,
    calcOpen,
    gridOpen,
    pricingOpen,
    authOpen,
    adminOpen,
  ]);

  const progressPct = questions.length > 0 ? Math.round(((currentIndex + 1) / questions.length) * 100) : 0;
  const formattedCounter = `${String(currentIndex + 1).padStart(2, '0')} / ${String(questions.length).padStart(2, '0')}`;
  const isUnderlineQuestion = Boolean(currentQuestion && /underlined/i.test(currentQuestion.question || ''));

  if (parentReportCode) {
    return (
      <ParentReportView
        code={parentReportCode}
        onExit={() => {
          setParentReportCode('');
          if (typeof window !== 'undefined') {
            window.history.replaceState({}, '', window.location.pathname);
          }
        }}
      />
    );
  }

  return (
    <div className={`app-shell ${screen === 'study' ? 'is-study-wide' : ''}`}>
      <header className="topbar">
        <div className="brand-lockup">
          <svg
            className="brand-mark"
            viewBox="0 0 32 32"
            fill="none"
            aria-hidden="true"
          >
            <rect width="32" height="32" rx="8" fill="#1B6B4A" />
            <path
              d="M9.5 16.8l4.1 4.1 8.9-9.1"
              stroke="#FFFFFF"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="24.5" cy="23.5" r="2.5" fill="#D97724" />
          </svg>
          <div className="brand">
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span className="brand-title">Passmark</span>
              {hasProAccess && (
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 3,
                    fontSize: '0.66rem',
                    fontWeight: 700,
                    letterSpacing: '0.03em',
                    padding: '2px 7px',
                    borderRadius: 999,
                    background: 'var(--jamb-soft)',
                    color: 'var(--jamb)',
                    border: '1px solid var(--jamb-border)',
                  }}
                >
                  <Crown size={10} aria-hidden="true" /> PRO
                </span>
              )}
            </div>
            <span className="brand-sub">JAMB · WAEC · NECO</span>
          </div>
        </div>
        {!isOnline && <span className="offline-pill">Offline</span>}
        {screen !== 'home' ? (
          <button
            type="button"
            className="pill-btn"
            onClick={() => {
              if (
                screen === 'study' &&
                studyMode === 'exam' &&
                questions.length > 0 &&
                !window.confirm('Leave this timed exam? Your current answers will be discarded.')
              ) {
                return;
              }
              setScreen(screen === 'study' ? 'subjects' : 'home');
            }}
          >
            <ArrowLeft size={15} /> Back
          </button>
        ) : (
          <div className="topbar-actions">
            <button type="button" className="pill-btn" onClick={() => setAuthOpen(true)}>
              <User size={15} color="#1b6b4a" /> {authUser ? 'Account' : 'Sign In'}
            </button>
            <div className="topbar-menu-wrap" ref={menuRef}>
              <button
                type="button"
                className="pill-btn pill-btn--icon"
                onClick={() => setMenuOpen((o) => !o)}
                aria-label="Open menu"
                aria-expanded={menuOpen}
                aria-haspopup="menu"
              >
                <MoreHorizontal size={18} />
              </button>
              {menuOpen && (
                <div className="topbar-menu-popover" role="menu">
                  <button
                    type="button"
                    className="topbar-menu-item"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      setAssistantOpen(true);
                    }}
                  >
                    <Bot size={16} color="#1b6b4a" /> Study Coach
                  </button>
                  <button
                    type="button"
                    className="topbar-menu-item"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      openPaywall('');
                    }}
                  >
                    <Crown size={16} color="#8f5106" /> {hasProAccess ? 'Passmark Pro (Active)' : 'Passmark Pro'}
                  </button>
                  <button
                    type="button"
                    className="topbar-menu-item"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      setParentOpen(true);
                    }}
                  >
                    <ShieldCheck size={16} color="#244b7a" /> Parent Snapshot
                  </button>
                  <div className="topbar-menu-divider" />
                  <button
                    type="button"
                    className="topbar-menu-item"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      setOnboardingOpen(true);
                    }}
                  >
                    <Settings2 size={16} color="#525854" /> {profile?.firstName ? 'Edit Study Goal' : 'Set Study Goal'}
                  </button>
                  {isAdmin && (
                    <button
                      type="button"
                      className="topbar-menu-item"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        setAdminOpen(true);
                      }}
                    >
                      <ShieldCheck size={16} color="#8f5106" /> Admin Panel
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </header>

      {screen === 'home' && (
        <main className="home-main">
          <section className={`hero-card goal-card ${goalReached ? 'is-complete' : ''}`}>
            <div className="goal-header-row">
              <h1 className="hero-greeting">
                {profile?.firstName ? `Hey ${profile.firstName}` : 'Ready to study?'}
              </h1>
              <span className={`goal-pct-pill ${goalReached ? 'is-complete' : ''}`}>{goalPct}%</span>
            </div>
            {profile?.targetExam && (
              <div style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-muted)', marginTop: 2 }}>
                Focus: {profile.targetExam.toUpperCase()} {profile.examYear || '2027'}
                {profile.targetExam === 'jamb' && profile.targetScore ? ` · Target ${profile.targetScore}+` : ' · Target A1–C6'}
              </div>
            )}
            <p className="hero-sub">
              {goalReached
                ? 'Daily goal reached. Keep practicing or wrap up for today.'
                : `${remainingGoal} more ${remainingGoal === 1 ? 'question' : 'questions'} to hit today's goal.`}
              {hasProAccess ? (
                <span style={{ display: 'block', marginTop: 4, fontSize: '0.8rem', fontWeight: 600, color: 'var(--jamb)' }}>
                  Passmark Pro active{activeSub?.expires_at ? ` · until ${new Date(activeSub.expires_at).toLocaleDateString('en-NG', { day: 'numeric', month: 'short' })}` : ''} · Unlimited access
                </span>
              ) : (
                <span style={{ display: 'block', marginTop: 4, fontSize: '0.8rem', fontWeight: 600, color: 'var(--jamb)' }}>
                  Free plan: {Math.max(0, FREE_DAILY_QUESTIONS - effectiveMcqUsed)} / {FREE_DAILY_QUESTIONS} questions left today
                </span>
              )}
            </p>
            <div className="goal-row">
              <span>
                Today's Goal: {progress.todayCount} / {progress.dailyGoal} questions
              </span>
              <span className="streak-pill">
                <Flame size={15} /> {progress.streak}-day streak
              </span>
            </div>
            <div
              className="progress-track"
              role="progressbar"
              aria-label="Daily study goal progress"
              aria-valuenow={goalPct}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div className="progress-fill" style={{ width: `${goalPct}%` }} />
            </div>
          </section>

          {savedSession?.questions?.length > 0 && (
            <div
              className="recommended-card"
              style={{ borderColor: 'var(--jamb-border)', background: 'var(--jamb-soft)' }}
            >
              <button
                type="button"
                className="recommended-body"
                style={{ textAlign: 'left', flex: 1 }}
                onClick={handleResumeSession}
              >
                <span className="recommended-eyebrow">Continue where you stopped</span>
                <div className="recommended-title">
                  <span>{savedSession.selectedSubject?.name || 'Study Session'}</span>
                  <span className="recommended-exam-tag">
                    Q{(savedSession.currentIndex || 0) + 1}/{savedSession.questions.length}
                  </span>
                </div>
              </button>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                <button
                  type="button"
                  className="pill-btn pill-btn--icon"
                  aria-label="Discard saved session"
                  onClick={handleDiscardSavedSession}
                >
                  <X size={14} />
                </button>
                <button
                  type="button"
                  className="pill-btn"
                  style={{ background: 'var(--jamb)', color: '#fff', borderColor: 'transparent' }}
                  onClick={handleResumeSession}
                >
                  Resume <ArrowRight size={14} />
                </button>
              </div>
            </div>
          )}

          {recommendedSubject && (
            <button
              type="button"
              className="recommended-card"
              onClick={() => startSubjectSession(recommendedSubject, null, recommendedExam)}
            >
              <div className="recommended-body">
                <span className="recommended-eyebrow">Recommended next</span>
                <div className="recommended-title">
                  <span>{recommendedSubject.icon || '📘'}</span>
                  <span>{recommendedSubject.name}</span>
                  <span className="recommended-exam-tag">
                    {recommendedExam.toUpperCase()}
                  </span>
                </div>
              </div>
              <ArrowRight size={18} color="#1b6b4a" />
            </button>
          )}

          {subjectsCatalog.length > 0 && (
            <section className="quick-subjects-section" aria-label="Quick subject jump-in">
              <div className="section-label">Your 9 Subjects · 1-Tap Jump-In</div>
              <div className="quick-subjects-strip">
                {subjectsCatalog.map((subj) => (
                  <button
                    key={subj.slug}
                    type="button"
                    className="quick-subject-chip"
                    onClick={() =>
                      startSubjectSession(
                        subj,
                        null,
                        subj.exams?.includes(primaryExam) ? primaryExam : subj.exams?.[0] || 'jamb'
                      )
                    }
                  >
                    <span className="quick-subject-icon">{subj.icon || '📘'}</span>
                    <span className="quick-subject-name">{subj.name}</span>
                  </button>
                ))}
              </div>
            </section>
          )}

          <div className="section-label">Choose Your Exam</div>
          <div className="exam-stack">
            {orderedExams.map((exam) => (
              <button
                key={exam.id}
                type="button"
                className={`exam-card ${exam.id}`}
                onClick={() => {
                  setSelectedExam(exam.id);
                  setPaperType('mcq');
                  setScreen('subjects');
                }}
              >
                <div className="exam-card-body">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <span className={`exam-badge ${exam.id}`}>{exam.badge}</span>
                    {profile?.targetExam === exam.id && (
                      <span
                        style={{
                          fontSize: '0.68rem',
                          fontWeight: 700,
                          padding: '2px 8px',
                          borderRadius: 999,
                          background: 'var(--jamb)',
                          color: '#ffffff',
                          marginBottom: 6,
                        }}
                      >
                        Your Focus
                      </span>
                    )}
                  </div>
                  <h2 className="exam-title">{exam.name}</h2>
                  <p className="exam-desc">{exam.desc}</p>
                </div>
                <ArrowRight size={20} color="#5c635e" className="exam-card-arrow" />
              </button>
            ))}
          </div>

          {progress.missedQuestions.length > 0 && (
            <button type="button" className="quick-fix-banner" onClick={startQuickFix}>
              <div className="quick-fix-body">
                <div className="quick-fix-title">
                  <Wrench size={16} color="#d97724" /> Quick Fix ({progress.missedQuestions.length} tricky ones)
                </div>
                <div className="quick-fix-sub">Clear the questions you missed earlier in 2 minutes.</div>
              </div>
              <ArrowRight size={18} color="#d97724" />
            </button>
          )}

          <button
            type="button"
            className="recommended-card"
            style={{ marginTop: 14, width: '100%', textAlign: 'left' }}
            onClick={() => setScreen('calendar')}
          >
            <div className="recommended-body">
              <div className="recommended-eyebrow">Weekly Planner</div>
              <div className="recommended-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <CalendarDays size={16} color="#1b6b4a" /> My Study Calendar
              </div>
            </div>
            <ArrowRight size={18} color="#1b6b4a" />
          </button>
        </main>
      )}

      {screen === 'calendar' && (
        <StudyCalendarView
          subjectsCatalog={subjectsCatalog}
          onStartScheduled={(ex, slug) => {
            const subj = subjectsCatalog.find((s) => s.slug === slug) || { slug, name: slug };
            startSubjectSession(subj, 'mcq', ex);
          }}
        />
      )}

      {screen === 'subjects' && (
        <main className="subjects-main">
          <div className="subjects-header">
            <span className={`exam-badge ${selectedExam}`}>{selectedExam?.toUpperCase()}</span>
            <h1 className="hero-greeting">Pick a Subject</h1>
          </div>

          <div className="mode-toggle">
            <button
              type="button"
              className={`mode-btn ${studyMode === 'practice' ? 'active' : ''}`}
              aria-pressed={studyMode === 'practice'}
              onClick={() => setStudyMode('practice')}
            >
              Calm Practice
            </button>
            <button
              type="button"
              className={`mode-btn ${studyMode === 'exam' ? 'active' : ''}`}
              aria-pressed={studyMode === 'exam'}
              onClick={() => {
                if (!hasProAccess) {
                  openPaywall('Timed Exam Simulation Mode is a Passmark Pro feature.');
                  return;
                }
                setStudyMode('exam');
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5 }}>
                {!hasProAccess && <Lock size={13} aria-hidden="true" />} Exam Mode (Timed)
              </span>
            </button>
          </div>

          {selectedExam !== 'jamb' && (
            <div className="mode-toggle">
              <button
                type="button"
                className={`mode-btn ${paperType === 'mcq' ? 'active' : ''}`}
                onClick={() => setPaperType('mcq')}
              >
                Paper I: Objective (MCQ)
              </button>
              <button
                type="button"
                className={`mode-btn ${paperType === 'theory' ? 'active' : ''}`}
                onClick={() => {
                  if (!hasProAccess && effectiveTheoryUsed >= FREE_DAILY_THEORY) {
                    openPaywall(`You've used your ${FREE_DAILY_THEORY} free theory answers for today. Upgrade to Passmark Pro for unlimited AI marking.`);
                    return;
                  }
                  setPaperType('theory');
                }}
              >
                Paper II: Essay {!hasProAccess ? `(${Math.max(0, FREE_DAILY_THEORY - effectiveTheoryUsed)} left)` : '/ Theory'}
              </button>
            </div>
          )}

          {(selectedExam === 'jamb' || paperType === 'mcq') && (
            <div className="mode-toggle" style={{ gridTemplateColumns: '1fr 1fr 1.25fr' }}>
              <button
                type="button"
                className={`mode-btn ${questionCountMode === '10' ? 'active' : ''}`}
                onClick={() => setQuestionCountMode('10')}
              >
                {hasProAccess ? '10 Qs · Quick' : '5 Qs · Free'}
              </button>
              <button
                type="button"
                className={`mode-btn ${questionCountMode === '20' ? 'active' : ''}`}
                onClick={() => {
                  if (!hasProAccess) {
                    openPaywall('20-question standard sets are part of Passmark Pro.');
                    return;
                  }
                  setQuestionCountMode('20');
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
                  {!hasProAccess && <Lock size={12} aria-hidden="true" />} 20 Qs
                </span>
              </button>
              <button
                type="button"
                className={`mode-btn ${questionCountMode === 'full' ? 'active' : ''}`}
                onClick={() => {
                  if (!hasProAccess) {
                    openPaywall('Full exam papers (40–60 questions) are part of Passmark Pro.');
                    return;
                  }
                  setQuestionCountMode('full');
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
                  {!hasProAccess && <Lock size={12} aria-hidden="true" />} {selectedExam === 'jamb' ? 'Full (40–60)' : 'Full (40)'}
                </span>
              </button>
            </div>
          )}

          {selectedExam === 'jamb' && (
            <div className="hero-card" style={{ marginBottom: 16, borderLeft: '5px solid var(--jamb)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                <div>
                  <span className="exam-badge jamb" style={{ marginBottom: 4 }}>
                    {hasProAccess ? 'Real CBT Simulation' : 'Passmark Pro'}
                  </span>
                  <h2 style={{ fontSize: '1.1rem', marginBottom: 2 }}>Full 4-Subject JAMB Mock (180 Qs)</h2>
                  <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                    Use of English (60) + 3 subjects (40 each) · 2-hour shared timer · Scored /400
                  </p>
                </div>
                <button
                  type="button"
                  className="pill-btn"
                  style={{ background: 'var(--jamb)', color: '#fff', borderColor: 'transparent', flexShrink: 0 }}
                  onClick={() => {
                    if (!hasProAccess) {
                      openPaywall('Full 4-Subject JAMB Mock (180 Qs, 2-hour timer, scored /400) is a Passmark Pro feature.');
                      return;
                    }
                    setMockSetupOpen((o) => !o);
                  }}
                >
                  {!hasProAccess && <Lock size={13} aria-hidden="true" />}
                  {hasProAccess ? (mockSetupOpen ? 'Hide' : 'Set Up') : 'Unlock'}
                </button>
              </div>

              {mockSetupOpen && (
                <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
                  <div className="section-label" style={{ marginTop: 0 }}>
                    Compulsory: Use of English (60 Qs) · Pick 3 more ({mockElectives.length}/3):
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
                    {subjectsCatalog
                      .filter((s) => s.slug !== 'english' && s.exams?.includes('jamb'))
                      .map((s) => {
                        const active = mockElectives.includes(s.slug);
                        return (
                          <button
                            key={s.slug}
                            type="button"
                            className="pill-btn"
                            style={{
                              fontSize: '0.78rem',
                              background: active ? 'var(--jamb-soft)' : 'var(--bg)',
                              borderColor: active ? 'var(--jamb)' : 'var(--border)',
                              color: active ? 'var(--jamb)' : 'var(--text)',
                            }}
                            onClick={() => toggleMockElective(s.slug)}
                          >
                            {s.icon} {s.name}
                          </button>
                        );
                      })}
                  </div>
                  <button
                    type="button"
                    className="primary-btn"
                    style={{ width: '100%' }}
                    disabled={mockElectives.length !== 3 || loadingQuestions}
                    onClick={startJambFullMock}
                  >
                    {loadingQuestions ? 'Loading 180 Questions...' : 'Start 180-Question JAMB CBT Mock'}
                  </button>
                </div>
              )}
            </div>
          )}

          {loadingQuestions ? (
            <div className="hero-card">Loading past questions...</div>
          ) : (
            <div className="subject-groups">
              {coreSubjects.length > 0 && (
                <section className="subject-group">
                  <div className="section-label">Core Subjects</div>
                  <div className="subject-grid">
                    {coreSubjects.map((subj) => {
                      const hasTheory = subj.exams?.includes('waec') || subj.exams?.includes('neco');
                      return (
                        <button
                          key={subj.slug}
                          type="button"
                          className="subject-card"
                          onClick={() => startSubjectSession(subj)}
                        >
                          <div className="subject-card-top">
                            <span className="subject-icon">{subj.icon || '📘'}</span>
                            <span className="subject-track-tag">{subj.track}</span>
                          </div>
                          <span className="subject-name">{subj.name}</span>
                          <div className="exam-support-pills">
                            {subj.exams?.includes('jamb') && <span className="support-pill is-jamb">JAMB</span>}
                            {hasTheory && <span className="support-pill is-theory">WAEC/NECO · Paper II</span>}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {electiveSubjects.length > 0 && (
                <section className="subject-group">
                  <div className="section-label">Commercial, Humanities & Tech</div>
                  <div className="subject-grid">
                    {electiveSubjects.map((subj) => {
                      const hasTheory = subj.exams?.includes('waec') || subj.exams?.includes('neco');
                      return (
                        <button
                          key={subj.slug}
                          type="button"
                          className="subject-card"
                          onClick={() => startSubjectSession(subj)}
                        >
                          <div className="subject-card-top">
                            <span className="subject-icon">{subj.icon || '📘'}</span>
                            <span className="subject-track-tag">{subj.track}</span>
                          </div>
                          <span className="subject-name">{subj.name}</span>
                          <div className="exam-support-pills">
                            {subj.exams?.includes('jamb') && <span className="support-pill is-jamb">JAMB</span>}
                            {hasTheory && <span className="support-pill is-theory">WAEC/NECO · Paper II</span>}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}
            </div>
          )}
        </main>
      )}

      {screen === 'study' && currentQuestion && (
        <main className="study-main">
          {mockSections.length > 0 && (
            <div className="quick-subjects-strip" style={{ marginBottom: 10 }}>
              {mockSections.map((sec) => {
                const isActive =
                  currentIndex >= sec.startIndex && currentIndex < sec.startIndex + sec.count;
                return (
                  <button
                    key={sec.slug}
                    type="button"
                    className="quick-subject-chip"
                    style={{
                      background: isActive ? 'var(--jamb)' : 'var(--surface)',
                      color: isActive ? '#fff' : 'var(--text)',
                      borderColor: isActive ? 'var(--jamb)' : 'var(--border)',
                    }}
                    onClick={() => setCurrentIndex(sec.startIndex)}
                  >
                    <span>{sec.name} ({sec.count})</span>
                  </button>
                );
              })}
            </div>
          )}

          {studyMode === 'exam' && (
            <div style={{ display: 'flex', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
              <button type="button" className="pill-btn" onClick={() => setCalcOpen(true)}>
                <Calculator size={14} color="#1b6b4a" /> Calculator
              </button>
              <button
                type="button"
                className="pill-btn"
                aria-pressed={Boolean(flagged[currentQuestion.id])}
                style={{
                  background: flagged[currentQuestion.id] ? 'var(--warn-soft)' : 'var(--surface)',
                  borderColor: flagged[currentQuestion.id] ? 'var(--warn)' : 'var(--border)',
                  color: flagged[currentQuestion.id] ? 'var(--warn)' : 'var(--text)',
                }}
                onClick={toggleFlagCurrent}
              >
                <Flag size={14} /> {flagged[currentQuestion.id] ? 'Flagged' : 'Flag'}
              </button>
            </div>
          )}

          <div className="study-progress-wrap">
            <div className="study-progress-row">
              <div
                className="study-progress-continuous"
                role="progressbar"
                aria-label={`Question ${currentIndex + 1} of ${questions.length}`}
                aria-valuenow={currentIndex + 1}
                aria-valuemin={1}
                aria-valuemax={Math.max(1, questions.length)}
              >
                <div className="study-progress-fill-bar" style={{ width: `${progressPct}%` }} />
              </div>
              {studyMode === 'practice' && (
                <button
                  type="button"
                  className="study-coach-inline-btn"
                  onClick={() => setAssistantOpen(true)}
                  aria-label="Open Study Coach"
                >
                  <Bot size={13} aria-hidden="true" /> Coach
                </button>
              )}
              <button
                type="button"
                className="study-progress-counter-btn"
                onClick={() => setGridOpen(true)}
                aria-label={`Open question navigator, currently question ${currentIndex + 1} of ${questions.length}`}
              >
                <Grid3X3 size={13} color="#525854" />
                {formattedCounter}
              </button>
            </div>
          </div>

          <div className="question-card">
            <div className="question-meta">
              <span className="question-meta-left">
                {selectedExam?.toUpperCase()} · {selectedSubject?.name}
              </span>
              {studyMode === 'exam' ? (
                <span className="question-timer">
                  <Clock size={14} /> {formatTimer(secondsLeft)}
                </span>
              ) : (
                <span className="question-meta-right">
                  {currentQuestion.year} · {currentQuestion.topic}
                </span>
              )}
            </div>

            <div className="question-instruction">
              {getQuestionInstruction(currentQuestion)}
            </div>

            {currentQuestion.passageText && (
              <details className="passage-card" open>
                <summary className="passage-summary">
                  <span>Read Passage</span>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Tap to collapse</span>
                </summary>
                <div className="passage-body math-content">
                  <MathText text={currentQuestion.passageText} />
                </div>
              </details>
            )}

            {currentQuestion.imageUrl && (
              <button
                type="button"
                className="question-image-btn"
                onClick={() => setLightboxUrl(currentQuestion.imageUrl)}
                aria-label="Zoom question diagram or image"
              >
                <img src={currentQuestion.imageUrl} alt="Question diagram" loading="lazy" />
                <span className="question-image-caption">Tap image to zoom</span>
              </button>
            )}

            <div className="question-text math-content">
              <MathText text={currentQuestion.question} underlineEmphasis={isUnderlineQuestion} />
            </div>

            {currentQuestion.type !== 'theory' ? (
              <>
                <div className="options-list">
                  {Object.entries(currentQuestion.options || {}).map(([letter, text]) => {
                    const isSelected = answers[currentQuestion.id] === letter;
                    const isRight = letter === currentQuestion.correctAnswer;

                    let stateClass = '';
                    if (isPracticeRevealed) {
                      if (isRight) stateClass = 'correct';
                      else if (isSelected) stateClass = 'wrong';
                    } else if (isSelected) {
                      stateClass = 'selected';
                    }

                    return (
                      <button
                        key={letter}
                        type="button"
                        className={`option-btn ${stateClass}`}
                        aria-pressed={isSelected}
                        onClick={() => handleSelectOption(letter)}
                      >
                        <span className="option-letter">{letter}</span>
                        <span className="option-text math-content">
                          <MathText text={text} />
                        </span>
                      </button>
                    );
                  })}
                </div>

                {showHint && !revealed[currentQuestion.id] && (
                  <div className="feedback-box review" role="status" aria-live="polite">
                    <strong>Hint:</strong>{' '}
                    <div className="feedback-body math-content">
                      <MathText text={currentQuestion.hint} />
                    </div>
                  </div>
                )}

                {isPracticeRevealed && (
                  <div
                    ref={feedbackRef}
                    role="status"
                    aria-live="polite"
                    className={`feedback-box ${
                      answers[currentQuestion.id] === currentQuestion.correctAnswer ? 'pass' : 'review'
                    }`}
                  >
                    <strong>
                      {answers[currentQuestion.id] === currentQuestion.correctAnswer
                        ? 'Correct.'
                        : `Not quite. The answer is ${currentQuestion.correctAnswer}.`}
                    </strong>
                    <div className="feedback-body math-content">
                      <MathText text={currentQuestion.explanation} />
                    </div>
                  </div>
                )}
              </>
            ) : (
              <>
                <textarea
                  className="theory-textarea"
                  placeholder="Write your WAEC/NECO theory answer here..."
                  value={theoryText}
                  onChange={(e) => setTheoryText(e.target.value)}
                />

                {showHint && (
                  <div className="feedback-box review">
                    <strong>Hint:</strong>{' '}
                    <div className="feedback-body math-content">
                      <MathText text={currentQuestion.hint} />
                    </div>
                  </div>
                )}

                {theoryGrade && (
                  <div ref={feedbackRef} role="status" aria-live="polite" className="feedback-box pass theory-grade-box">
                    <strong>
                      Score: {theoryGrade.score} / {theoryGrade.maxMarks} marks
                    </strong>
                    <p className="theory-feedback-text">{theoryGrade.feedback}</p>
                    {theoryGrade.improvements?.length > 0 && (
                      <div className="theory-improvements">
                        <strong>Key marking points to include:</strong>
                        <ul className="theory-improvements-list">
                          {theoryGrade.improvements.map((pt, idx) => (
                            <li key={idx}>{pt}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    <div className="theory-sample-answer math-content">
                      <strong>Model A1 Answer:</strong> {theoryGrade.sampleAnswer}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          <div className="sticky-study-bar">
            {hintNudgeActive && studyMode === 'practice' && !showHint && !revealed[currentQuestion.id] && !theoryGrade && (
              <div className="hint-nudge-pill" role="status" aria-live="polite">
                <button
                  type="button"
                  className="hint-nudge-action"
                  onClick={() => {
                    setShowHint(true);
                    setHintNudgeActive(false);
                  }}
                >
                  <Lightbulb size={14} aria-hidden="true" />
                  {currentQuestion.type === 'theory' ? 'Need a marking clue? View hint' : 'Want a small nudge? View hint'}
                </button>
                <button
                  type="button"
                  className="hint-nudge-dismiss"
                  aria-label="Dismiss hint nudge"
                  onClick={() => {
                    setHintNudgeDismissed((p) => ({ ...p, [currentQuestion.id]: true }));
                    setHintNudgeActive(false);
                  }}
                >
                  <X size={13} aria-hidden="true" />
                </button>
              </div>
            )}
            <div className="sticky-study-inner">
              {currentQuestion.type !== 'theory' ? (
                <>
                  {currentIndex > 0 && (
                    <button
                      type="button"
                      className="secondary-btn sticky-icon-btn"
                      aria-label="Previous question"
                      onClick={() => {
                        setCurrentIndex((i) => Math.max(0, i - 1));
                        setShowHint(false);
                        setTheoryText('');
                        setTheoryGrade(null);
                      }}
                    >
                      <ArrowLeft size={18} />
                    </button>
                  )}

                  {studyMode === 'practice' && !revealed[currentQuestion.id] && (
                    <button
                      type="button"
                      className={`secondary-btn sticky-secondary-btn ${hintNudgeActive && !showHint ? 'is-hint-nudged' : ''}`}
                      aria-pressed={showHint}
                      onClick={() => {
                        setShowHint((h) => !h);
                        setHintNudgeActive(false);
                      }}
                    >
                      <Lightbulb size={15} color="#8f5106" /> {showHint ? 'Hide' : 'Hint'}
                    </button>
                  )}

                  {isPracticeRevealed && (
                    <button
                      type="button"
                      className="secondary-btn sticky-secondary-btn"
                      onClick={() => setTutorOpen(true)}
                    >
                      <Sparkles size={15} color="#1b6b4a" /> Explain
                    </button>
                  )}

                  {studyMode === 'exam' && (
                    <button
                      type="button"
                      className="secondary-btn sticky-secondary-btn"
                      onClick={() => {
                        const unanswered = questions.length - Object.keys(answers).length;
                        if (
                          unanswered > 0 &&
                          !window.confirm(`You have ${unanswered} unanswered question(s). Submit exam now?`)
                        ) {
                          return;
                        }
                        finishSession();
                      }}
                    >
                      Submit ({Object.keys(answers).length}/{questions.length})
                    </button>
                  )}

                  <button
                    type="button"
                    className="primary-btn sticky-primary-btn"
                    onClick={handleNext}
                    disabled={studyMode === 'practice' && !revealed[currentQuestion.id]}
                  >
                    {currentIndex < questions.length - 1 ? 'Next' : 'Finish'} <ArrowRight size={16} />
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="secondary-btn sticky-secondary-btn"
                    aria-pressed={showHint}
                    onClick={() => setShowHint((h) => !h)}
                  >
                    <Lightbulb size={15} color="#8f5106" /> {showHint ? 'Hide' : 'Hint'}
                  </button>
                  {!theoryGrade ? (
                    <button
                      type="button"
                      className="primary-btn sticky-primary-btn"
                      onClick={handleGradeTheory}
                      disabled={gradingTheory || theoryText.trim().length === 0}
                    >
                      <Sparkles size={15} /> {gradingTheory ? 'Grading...' : 'Grade'}
                    </button>
                  ) : (
                    <button type="button" className="primary-btn sticky-primary-btn" onClick={handleNext}>
                      {currentIndex < questions.length - 1 ? 'Next' : 'Done'} <ArrowRight size={16} />
                    </button>
                  )}
                </>
              )}
            </div>
            <div className="cbt-shortcut-hint">
              CBT Keys: <strong>A-D</strong> select · <strong>P / N</strong> prev/next · <strong>R</strong> flag · <strong>S</strong> submit
            </div>
          </div>
        </main>
      )}

      {screen === 'verdict' && verdict && (
        <main className="verdict-main">
          <div className="verdict-card">
            <CheckCircle2
              size={42}
              color={verdict.passedForUni ? '#1b7a4b' : '#b4690e'}
              style={{ marginBottom: 6 }}
            />
            <div className="verdict-exam-label">
              {verdict.exam.toUpperCase()} · {selectedSubject?.name}
            </div>
            <div className="verdict-score">
              {verdict.grade ? `${verdict.grade} (${verdict.percentage}%)` : `${verdict.projectedScore}/400`}
            </div>
            <div className="verdict-label">{verdict.label}</div>
            {verdict.exam === 'jamb' && profile?.targetScore && typeof verdict.projectedScore === 'number' && (
              <div style={{ fontSize: '0.82rem', fontWeight: 600, color: verdict.projectedScore >= profile.targetScore ? 'var(--pass)' : 'var(--warn)', marginBottom: 6 }}>
                {verdict.projectedScore >= profile.targetScore
                  ? `Goal met: ${verdict.projectedScore - profile.targetScore} pts above your ${profile.targetScore}+ target.`
                  : `${profile.targetScore - verdict.projectedScore} pts away from your ${profile.targetScore}+ JAMB target.`}
              </div>
            )}
            <p className="verdict-copy">{verdict.verdict}</p>

            <div className="verdict-breakdown">
              <div className="breakdown-stat is-correct">
                <div className="breakdown-val">{verdict.correctCount ?? 0}</div>
                <div className="breakdown-lbl">Correct</div>
              </div>
              <div className="breakdown-stat is-missed">
                <div className="breakdown-val">{verdict.missedCount ?? 0}</div>
                <div className="breakdown-lbl">Missed</div>
              </div>
            </div>

            {verdict.subjectScores?.length > 0 && (
              <div className="readiness-list" style={{ marginBottom: 16, textAlign: 'left' }}>
                {verdict.subjectScores.map((s) => (
                  <div key={s.name} className="readiness-row">
                    <span className="readiness-label">
                      <strong>{s.name}</strong> ({s.correct}/{s.total})
                    </span>
                    <span className="readiness-score is-pass">{s.score}/100</span>
                  </div>
                ))}
              </div>
            )}

            <div className="action-row verdict-actions">
              <button type="button" className="primary-btn" onClick={() => setScreen('home')}>
                <BookOpen size={15} /> Back Home
              </button>
              {verdict.sessionMissed?.length > 0 ? (
                <button
                  type="button"
                  className="secondary-btn review-missed-btn"
                  onClick={startSessionMissedReview}
                >
                  <Wrench size={15} color="#8f5106" /> Review Missed ({verdict.sessionMissed.length})
                </button>
              ) : (
                <button type="button" className="secondary-btn" onClick={() => startSubjectSession(selectedSubject)}>
                  <RotateCcw size={15} /> Practice Again
                </button>
              )}
              <div style={{ display: 'flex', justifyContent: 'center', gap: 16, paddingTop: 4 }}>
                <button
                  type="button"
                  onClick={() => setAssistantOpen(true)}
                  style={{
                    minHeight: 44,
                    fontSize: '0.84rem',
                    fontWeight: 600,
                    color: 'var(--jamb)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                  }}
                >
                  <Bot size={14} /> Study Coach Summary
                </button>
                {verdict.sessionMissed?.length > 0 && (
                  <button
                    type="button"
                    onClick={() => startSubjectSession(selectedSubject)}
                    style={{
                      minHeight: 44,
                      fontSize: '0.84rem',
                      fontWeight: 600,
                      color: 'var(--text-muted)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                    }}
                  >
                    <RotateCcw size={14} /> Practice Again
                  </button>
                )}
              </div>
            </div>
          </div>
        </main>
      )}

      <footer className="footer-link">
        Passmark · JAMB · WAEC · NECO Prep{' '}
        <button
          type="button"
          onClick={() => setOnboardingOpen(true)}
          style={{
            background: 'none',
            border: 'none',
            color: 'inherit',
            textDecoration: 'underline',
            cursor: 'pointer',
            fontSize: 'inherit',
            minHeight: 44,
            padding: '0 8px',
          }}
        >
          {profile?.firstName ? 'Edit Goal' : 'Set Goal'}
        </button>
      </footer>

      {screen === 'home' && !assistantOpen && !tutorOpen && !menuOpen && !pricingOpen && !authOpen && !adminOpen && !parentOpen && (
        <button
          type="button"
          className="coach-fab"
          onClick={() => setAssistantOpen(true)}
          aria-label="Open Study Coach"
        >
          <Bot size={18} color="#1b6b4a" aria-hidden="true" />
          <span>Study Coach</span>
        </button>
      )}

      <TutorDrawer
        open={tutorOpen}
        onClose={() => setTutorOpen(false)}
        question={currentQuestion}
        selectedAnswer={answers[currentQuestion?.id]}
        hasProAccess={hasProAccess}
        aiRemaining={aiRemaining}
        aiDailyLimit={FREE_DAILY_AI_PROMPTS}
        onRequirePro={checkAiQuota}
      />

      <StudyAssistantDrawer
        open={assistantOpen}
        onClose={() => setAssistantOpen(false)}
        progress={progress}
        hasProAccess={hasProAccess}
        aiRemaining={aiRemaining}
        aiDailyLimit={FREE_DAILY_AI_PROMPTS}
        onRequirePro={checkAiQuota}
      />

      <ParentSnapshotModal
        open={parentOpen}
        onClose={() => setParentOpen(false)}
        progress={progress}
        health={health}
        user={authUser}
        onResetProgress={() => setProgress(resetProgress())}
      />

      <CalculatorModal open={calcOpen} onClose={() => setCalcOpen(false)} />

      <QuestionGridDrawer
        open={gridOpen}
        onClose={() => setGridOpen(false)}
        questions={questions}
        currentIndex={currentIndex}
        answers={answers}
        flagged={flagged}
        onSelectIndex={(idx) => setCurrentIndex(idx)}
      />

      <OnboardingModal
        open={onboardingOpen}
        initialProfile={profile}
        onClose={() => setOnboardingOpen(false)}
        onSave={(next) => {
          saveProfile(next);
          setProfile(next);
          setOnboardingOpen(false);
          showToast(`Focus updated to ${next.targetExam.toUpperCase()} ${next.examYear}${next.targetExam === 'jamb' ? ` (${next.targetScore}+)` : ''}.`);
        }}
      />

      {toast && (
        <div
          role="status"
          aria-live="polite"
          style={{
            position: 'fixed',
            top: 'calc(64px + env(safe-area-inset-top, 0px))',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 60,
            maxWidth: 'calc(100vw - 32px)',
            background: '#141715',
            color: '#ffffff',
            fontSize: '0.84rem',
            fontWeight: 500,
            padding: '10px 16px',
            borderRadius: 999,
            boxShadow: '0 8px 24px rgba(0, 0, 0, 0.2)',
            textAlign: 'center',
          }}
        >
          {toast}
        </div>
      )}

      <PricingModal
        open={pricingOpen}
        onClose={() => {
          setPricingOpen(false);
          setPricingReason('');
        }}
        profile={profile}
        progress={progress}
        user={authUser}
        reason={pricingReason}
        hasProAccess={hasProAccess}
        activeSub={activeSub}
        isAdmin={isAdmin}
        onRefreshStatus={async () => {
          if (!authUser?.id) return false;
          const sub = await fetchActiveSubscription(authUser.id);
          setActiveSub(sub);
          if (sub) {
            showToast('Passmark Pro is active!');
            return true;
          }
          return false;
        }}
      />

      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        user={authUser}
        hasProAccess={hasProAccess}
        activeSub={activeSub}
        isAdmin={isAdmin}
        onAuthSuccess={(u) => {
          setAuthUser(u);
          if (!u) {
            setProfile(null);
            setProgress(loadProgress());
          }
        }}
      />

      {proWelcomeOpen && (
        <div
          className="drawer-backdrop"
          onClick={() => setProWelcomeOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Welcome to Passmark Pro"
        >
          <div className="drawer-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-header">
              <div className="sheet-handle-wrap" aria-hidden="true">
                <span className="sheet-handle" />
              </div>
              <div className="sheet-title-row">
                <div className="sheet-title-group">
                  <Crown size={18} color="#1b6b4a" />
                  <strong className="sheet-title">Welcome to Passmark Pro</strong>
                </div>
                <button
                  type="button"
                  className="pill-btn"
                  onClick={() => setProWelcomeOpen(false)}
                  aria-label="Close welcome modal"
                >
                  <X size={16} /> Close
                </button>
              </div>
            </div>
            <div className="sheet-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div
                style={{
                  background: 'var(--jamb-soft)',
                  border: '1px solid var(--jamb-border)',
                  borderRadius: 14,
                  padding: '16px 18px',
                  textAlign: 'center',
                }}
              >
                <CheckCircle2 size={36} color="#1b6b4a" style={{ marginBottom: 6 }} />
                <div style={{ fontWeight: 700, fontSize: '1.08rem', color: 'var(--text)' }}>
                  Payment confirmed
                </div>
                <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)', marginTop: 4 }}>
                  {activeSub?.plan === 'season' ? 'Exam Season Pass' : 'Monthly Pass'} is now active
                  {activeSub?.expires_at
                    ? ` until ${new Date(activeSub.expires_at).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' })}`
                    : ''}
                  .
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
                  gap: 8,
                  fontSize: '0.86rem',
                  color: 'var(--text)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <CheckCircle2 size={15} color="#1b6b4a" /> Unlimited daily JAMB, WAEC &amp; NECO questions
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <CheckCircle2 size={15} color="#1b6b4a" /> Full 4-subject 180-question JAMB CBT mocks
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <CheckCircle2 size={15} color="#1b6b4a" /> Unlimited AI Study Coach &amp; worked explanations
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <CheckCircle2 size={15} color="#1b6b4a" /> Unlimited WAEC/NECO Paper II theory marking
                </div>
              </div>

              <button
                type="button"
                className="primary-btn"
                style={{ width: '100%' }}
                onClick={() => {
                  setProWelcomeOpen(false);
                  setScreen('home');
                }}
              >
                Start Practicing <ArrowRight size={16} />
              </button>
            </div>
          </div>
        </div>
      )}

      {lightboxUrl && (
        <div
          className="lightbox-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Zoomed diagram"
          onClick={() => setLightboxUrl('')}
        >
          <img
            src={lightboxUrl}
            alt="Zoomed question diagram"
            className="lightbox-img"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}

      <AdminModal open={adminOpen} onClose={() => setAdminOpen(false)} />
    </div>
  );
}
