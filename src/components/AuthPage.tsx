import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { Eye, EyeOff, Loader2, MailCheck } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { auth, googleProvider } from '../firebase';
import authEditorialDeskImg from '../assets/images/auth_editorial_desk_1796232702795.jpg';
import { MarkMateLogo } from './MarkMateLogo';
import { ThemeToggle } from './ThemeToggle';
import { InkTick, InkUnderline, MessyNote } from './HandMarks';
import { NON_AFFILIATION_DISCLAIMER } from '../utils/compliance';
import type { LegalPageId } from '../utils/routing';
import type { ThemeMode } from '../utils/theme';

interface AuthPageProps {
  currentUser: User | null;
  initialMode?: AuthMode;
  onBackToHome?: () => void;
  onExplorePublic: () => void;
  onOpenLegalPage?: (page: LegalPageId) => void;
  onVerificationRefreshed: () => Promise<void>;
  theme: ThemeMode;
  onToggleTheme: () => void;
}

type AuthMode = 'signin' | 'signup';

function formatAuthError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('auth/invalid-credential') || msg.includes('auth/wrong-password')) {
    return 'Incorrect email or password. Please check your credentials and try again.';
  }
  if (msg.includes('auth/user-not-found')) {
    return 'No account found with that email address. Switch to Create Account to sign up.';
  }
  if (msg.includes('auth/email-already-in-use')) {
    return 'An account with this email already exists. Switch to Sign In instead.';
  }
  if (msg.includes('auth/weak-password')) {
    return 'Please choose a password with at least 6 characters.';
  }
  if (msg.includes('auth/operation-not-allowed')) {
    return 'Email/Password sign-in is not enabled in the Firebase Console yet. Enable Email/Password under Authentication > Sign-in method, or use Continue with Google.';
  }
  if (msg.includes('auth/popup-closed-by-user')) {
    return 'Google sign-in window was closed before completing.';
  }
  return msg;
}

export function AuthPage({
  currentUser,
  initialMode = 'signin',
  onBackToHome,
  onExplorePublic,
  onOpenLegalPage,
  onVerificationRefreshed,
  theme,
  onToggleTheme,
}: AuthPageProps) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  async function handleGoogleAuth() {
    setErrorMsg(null);
    setInfoMsg(null);
    setGoogleLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setErrorMsg(formatAuthError(err));
    } finally {
      setGoogleLoading(false);
    }
  }

  async function handleEmailSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setErrorMsg('Please enter your email address and password.');
      return;
    }

    if (mode === 'signup' && password.length < 6) {
      setErrorMsg('Password must be at least 6 characters.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'signup') {
        const cred = await createUserWithEmailAndPassword(
          auth,
          trimmedEmail,
          password
        );
        if (fullName.trim()) {
          await updateProfile(cred.user, {
            displayName: fullName.trim().slice(0, 80),
          });
        }
        await sendEmailVerification(cred.user);
        setInfoMsg(
          `Verification link sent to ${trimmedEmail}. Verify your inbox to sync your MarkMate account.`
        );
      } else {
        await signInWithEmailAndPassword(auth, trimmedEmail, password);
      }
    } catch (err) {
      setErrorMsg(formatAuthError(err));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResendVerification() {
    if (!currentUser) return;
    setErrorMsg(null);
    setInfoMsg(null);
    setSubmitting(true);
    try {
      await sendEmailVerification(currentUser);
      setInfoMsg(`Verification email resent to ${currentUser.email}.`);
    } catch (err) {
      setErrorMsg(formatAuthError(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 bg-white text-slate-900">
      {/* Left Minimal Form Column */}
      <div className="lg:col-span-6 flex flex-col justify-between px-5 py-4 sm:px-10 lg:px-14 lg:py-5">
        <header className="flex items-center justify-between gap-4">
          {onBackToHome ? (
            <button
              type="button"
              onClick={onBackToHome}
              aria-label="Back to MarkMate home"
              className="rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-800"
            >
              <MarkMateLogo size={28} wordmarkClassName="text-lg" />
            </button>
          ) : (
            <MarkMateLogo size={28} wordmarkClassName="text-lg" />
          )}
          <div className="flex items-center gap-3">
            {onBackToHome && (
              <button
                type="button"
                onClick={onBackToHome}
                className="text-xs font-medium text-slate-600 hover:text-slate-900 hover:underline whitespace-nowrap shrink-0"
              >
                Home
              </button>
            )}
            <button
              type="button"
              onClick={onExplorePublic}
              className="text-xs font-medium text-slate-600 hover:text-slate-900 hover:underline whitespace-nowrap shrink-0"
            >
              Browse Public Library
            </button>
            <ThemeToggle
              theme={theme}
              onToggle={onToggleTheme}
              variant="icon"
              className="h-8 w-8"
            />
          </div>
        </header>

        <main className="mx-auto my-auto w-full max-w-[360px] py-3">
          {currentUser && !currentUser.emailVerified ? (
            <div className="space-y-4">
              <div className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-blue-800">
                <MailCheck className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h1 className="font-display text-xl font-bold tracking-tight text-slate-900 text-balance">
                  Verify your email
                </h1>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                  We sent a confirmation link to{' '}
                  <span className="font-medium text-slate-900">
                    {currentUser.email}
                  </span>
                  . Confirm your email to unlock Firestore cloud sync and Dodo
                  Payments checkout.
                </p>
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900"
                >
                  {errorMsg}
                </div>
              )}

              {infoMsg && (
                <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-900">
                  {infoMsg}
                </div>
              )}

              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => void onVerificationRefreshed()}
                  className="w-full rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 transition-colors"
                >
                  I&apos;ve Verified — Continue
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleResendVerification()}
                  className="w-full rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors disabled:opacity-50"
                >
                  Resend Verification Link
                </button>
                <button
                  type="button"
                  onClick={() => void signOut(auth)}
                  className="w-full py-1.5 text-xs font-medium text-slate-500 hover:text-slate-900"
                >
                  Sign out and use a different account
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3.5">
              <div>
                <h1 className="font-display text-xl font-bold tracking-tight text-slate-900 text-balance">
                  {mode === 'signin' ? (
                    <>
                      Sign in to{' '}
                      <InkUnderline tone="red">MarkMate</InkUnderline>
                    </>
                  ) : (
                    <>
                      Create your{' '}
                      <InkUnderline tone="green">account</InkUnderline>
                    </>
                  )}
                </h1>
                <p className="mt-1 text-xs text-slate-600">
                  {mode === 'signin'
                    ? 'Free Preview mode for all users. Paid Pro unlocks Stable ($0.02/page).'
                    : 'Preview is free for all users. Pro is $20/mo for 1,000 Stable pages.'}
                </p>
              </div>

              {/* Segmented Sign In / Create Account Tabs */}
              <div
                role="tablist"
                aria-label="Authentication mode"
                className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'signin'}
                  onClick={() => {
                    setMode('signin');
                    setErrorMsg(null);
                    setInfoMsg(null);
                  }}
                  className={`rounded-md py-2 sm:py-1.5 text-xs font-semibold transition-colors ${
                    mode === 'signin'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'signup'}
                  onClick={() => {
                    setMode('signup');
                    setErrorMsg(null);
                    setInfoMsg(null);
                  }}
                  className={`rounded-md py-2 sm:py-1.5 text-xs font-semibold transition-colors ${
                    mode === 'signup'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Create Account
                </button>
              </div>

              {/* Continue with Google (Firebase Auth Popup) */}
              <button
                type="button"
                disabled={googleLoading || submitting}
                onClick={() => void handleGoogleAuth()}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 hover:bg-slate-50 transition-colors disabled:opacity-50"
              >
                {googleLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin text-slate-600" aria-hidden="true" />
                ) : (
                  <svg
                    className="h-4 w-4 shrink-0"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                  >
                    <path
                      fill="#4285F4"
                      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                    />
                  </svg>
                )}
                <span>
                  {mode === 'signin'
                    ? 'Continue with Google'
                    : 'Sign up with Google'}
                </span>
              </button>

              <div className="relative flex items-center">
                <div className="flex-grow border-t border-slate-200" />
                <span className="mx-3 shrink-0 text-[11px] text-slate-400">
                  or with email
                </span>
                <div className="flex-grow border-t border-slate-200" />
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900"
                >
                  {errorMsg}
                </div>
              )}

              {infoMsg && (
                <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-900">
                  {infoMsg}
                </div>
              )}

              <form onSubmit={handleEmailSubmit} className="space-y-2.5">
                {mode === 'signup' && (
                  <div>
                    <label
                      htmlFor="auth-fullname"
                      className="block text-xs font-medium text-slate-700"
                    >
                      Full Name
                    </label>
                    <input
                      id="auth-fullname"
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="e.g. Dr. Nadira Khan"
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 sm:py-1.5 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-800 focus:outline-none"
                    />
                  </div>
                )}

                <div>
                  <label
                    htmlFor="auth-email"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Email Address
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@university.edu"
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 sm:py-1.5 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-800 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="auth-password"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Password
                  </label>
                  <div className="relative mt-1">
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete={
                        mode === 'signin' ? 'current-password' : 'new-password'
                      }
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={
                        mode === 'signin'
                          ? 'Enter your password'
                          : 'At least 6 characters'
                      }
                      className="w-full rounded-lg border border-slate-200 bg-white py-2.5 sm:py-1.5 pl-3 pr-10 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-800 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={
                        showPassword ? 'Hide password' : 'Show password'
                      }
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 p-2 text-slate-400 hover:text-slate-700"
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting || googleLoading}
                  className="mt-1 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 transition-colors disabled:opacity-50"
                >
                  {submitting && (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  )}
                  <span>
                    {mode === 'signin' ? 'Sign In' : 'Create Account'}
                  </span>
                </button>
              </form>

              <p className="text-[11px] leading-relaxed text-slate-500 text-center">
                By continuing, you agree to MarkMate&apos;s{' '}
                <button
                  type="button"
                  onClick={() => onOpenLegalPage?.('terms')}
                  className="font-semibold text-slate-700 hover:text-blue-800 underline underline-offset-2"
                >
                  Terms of Service
                </button>{' '}
                and{' '}
                <button
                  type="button"
                  onClick={() => onOpenLegalPage?.('privacy')}
                  className="font-semibold text-slate-700 hover:text-blue-800 underline underline-offset-2"
                >
                  Privacy Policy
                </button>
                .
              </p>
            </div>
          )}
        </main>

        <footer className="space-y-1.5 text-[11px] text-slate-500 pt-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {onBackToHome && (
                <button
                  type="button"
                  onClick={onBackToHome}
                  className="hover:text-slate-900 hover:underline"
                >
                  Boards
                </button>
              )}
              <button
                type="button"
                onClick={() => onOpenLegalPage?.('terms')}
                className="hover:text-slate-900 hover:underline"
              >
                Terms
              </button>
              <button
                type="button"
                onClick={() => onOpenLegalPage?.('privacy')}
                className="hover:text-slate-900 hover:underline"
              >
                Privacy
              </button>
              <button
                type="button"
                onClick={() => onOpenLegalPage?.('dmca')}
                className="hover:text-slate-900 hover:underline"
              >
                Copyright / DMCA
              </button>
              <button
                type="button"
                onClick={() => onOpenLegalPage?.('refunds')}
                className="hover:text-slate-900 hover:underline"
              >
                Refunds
              </button>
            </div>
            <span>Secured by Firebase &amp; Dodo Payments</span>
          </div>
          <p className="text-[10px] leading-snug text-slate-400">
            {NON_AFFILIATION_DISCLAIMER}
          </p>
        </footer>
      </div>

      {/* Right Minimal Editorial Side Picture */}
      <aside
        aria-label="Editorial study desk preview"
        className="hidden lg:block lg:col-span-6 relative h-full min-h-0 overflow-hidden bg-slate-200"
      >
        {!imgFailed ? (
          <img
            src={authEditorialDeskImg}
            alt="Minimalist stacked examination booklets and matte black fountain pen on a calm slate desk"
            decoding="async"
            onError={() => setImgFailed(true)}
            className="absolute inset-0 block h-full w-full object-cover object-center"
          />
        ) : (
          <div className="absolute inset-0 h-full w-full bg-gradient-to-br from-slate-200 via-slate-100 to-slate-300" />
        )}

        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-slate-950/75 via-slate-950/15 to-transparent" />

        <div className="absolute bottom-7 left-8 right-8 text-white">
          <div className="mb-2 inline-flex items-center gap-1.5">
            <InkTick size={22} />
            <MessyNote tone="green" rotate={-3} className="text-3xl text-[#4ade80]">
              marked properly!
            </MessyNote>
          </div>
          <p className="font-display text-lg font-semibold tracking-tight text-balance max-w-md">
            Examiner-grade feedback grounded in syllabus marking schemes.
          </p>
          <p className="mt-1.5 text-xs text-slate-200">
            Cambridge CAIE · Edexcel · OCR · IB · WJEC
          </p>
        </div>
      </aside>
    </div>
  );
}
