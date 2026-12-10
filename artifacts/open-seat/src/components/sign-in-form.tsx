import { useState } from 'react';
import { Eye, EyeOff, LogIn } from 'lucide-react';
import type { SessionResponse } from '@workspace/api-client-react';
import { btnGhost, btnPrimary, inputCls, labelCls } from '@/components/shell';
import { cn } from '@/lib/utils';

type Mode = 'login' | 'register';

/**
 * Email + password sign-in and sign-up, with Replit sign-in beneath.
 * The server answers both like demo-login (a session cookie plus the profile), so the page
 * hands the result to the same applySession and a new account goes on to "A few details".
 */
export function SignInForm({
  onSession,
  onReplit,
}: {
  onSession: (s: SessionResponse) => void;
  onReplit: () => void;
}) {
  const [mode, setMode] = useState<Mode>('login');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const register = mode === 'register';

  const switchMode = (next: Mode) => {
    setMode(next);
    setErr('');
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    if (register && !firstName.trim()) return setErr('Please enter your first name.');
    if (!email.trim()) return setErr('Please enter your email address.');
    if (register && password.length < 8) return setErr('Use a password of at least 8 characters.');
    if (!password) return setErr('Please enter your password.');
    setBusy(true);
    try {
      const res = await fetch(register ? '/api/auth/register' : '/api/auth/password-login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(register ? { firstName: firstName.trim(), lastName: lastName.trim(), email: email.trim(), password } : { email: email.trim(), password }),
      });
      const data = (await res.json().catch(() => null)) as (SessionResponse & { error?: string }) | null;
      if (!res.ok || !data?.user) {
        setErr(data?.error ?? 'Could not sign in. Please try again.');
        return;
      }
      setPassword('');
      onSession(data);
    } catch {
      setErr('Could not reach Open Seat. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div role="tablist" aria-label="Sign in or create an account" className="grid grid-cols-2 gap-1 rounded-xl bg-secondary/60 p-1">
        {(['login', 'register'] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            onClick={() => switchMode(m)}
            className={cn(
              'h-10 rounded-lg text-sm font-semibold transition',
              mode === m ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
            )}
            data-testid={`tab-${m}`}
          >
            {m === 'login' ? 'Log in' : 'Create account'}
          </button>
        ))}
      </div>

      <form className="space-y-4" onSubmit={submit} noValidate>
        {register && (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls} htmlFor="signup-first-name">First name</label>
              <input
                id="signup-first-name"
                className={inputCls}
                value={firstName}
                maxLength={60}
                autoComplete="given-name"
                onChange={(e) => setFirstName(e.target.value)}
                data-testid="input-signup-first-name"
              />
            </div>
            <div>
              <label className={labelCls} htmlFor="signup-last-name">
                Last name <span className="font-normal text-muted-foreground">(optional)</span>
              </label>
              <input
                id="signup-last-name"
                className={inputCls}
                value={lastName}
                maxLength={60}
                autoComplete="family-name"
                onChange={(e) => setLastName(e.target.value)}
                data-testid="input-signup-last-name"
              />
            </div>
          </div>
        )}
        <div>
          <label className={labelCls} htmlFor="signin-email">Email</label>
          <input
            id="signin-email"
            type="email"
            inputMode="email"
            className={inputCls}
            value={email}
            maxLength={254}
            autoComplete={register ? 'email' : 'username'}
            placeholder="you@example.com"
            onChange={(e) => setEmail(e.target.value)}
            data-testid="input-email"
          />
        </div>
        <div>
          <label className={labelCls} htmlFor="signin-password">Password</label>
          <div className="relative">
            <input
              id="signin-password"
              type={showPassword ? 'text' : 'password'}
              className={cn(inputCls, 'pr-12')}
              value={password}
              maxLength={200}
              autoComplete={register ? 'new-password' : 'current-password'}
              onChange={(e) => setPassword(e.target.value)}
              data-testid="input-password"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute inset-y-0 right-1 my-auto flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground"
              data-testid="button-toggle-password"
            >
              {showPassword ? <EyeOff className="h-[18px] w-[18px]" /> : <Eye className="h-[18px] w-[18px]" />}
            </button>
          </div>
          {register && <p className="mt-1.5 text-xs text-muted-foreground">At least 8 characters.</p>}
        </div>

        {err && (
          <p className="text-sm text-destructive" role="alert" data-testid="text-signin-error">
            {err}
          </p>
        )}

        <button type="submit" className={btnPrimary} disabled={busy} data-testid="button-submit-signin">
          {busy ? (register ? 'Creating account…' : 'Logging in…') : register ? 'Create account' : 'Log in'}
        </button>
      </form>

      <p className="text-center text-sm text-muted-foreground">
        {register ? 'Already have an account? ' : 'New to Open Seat? '}
        <button
          type="button"
          className="font-semibold text-primary underline-offset-4 hover:underline"
          onClick={() => switchMode(register ? 'login' : 'register')}
          data-testid="link-switch-mode"
        >
          {register ? 'Log in' : 'Create an account'}
        </button>
      </p>

      <div className="flex items-center gap-3 text-xs text-muted-foreground" aria-hidden="true">
        <span className="h-px flex-1 bg-border" />
        or
        <span className="h-px flex-1 bg-border" />
      </div>

      <button type="button" className={cn(btnGhost, 'w-full gap-2')} onClick={onReplit} data-testid="button-login">
        <LogIn className="h-4 w-4" />
        Continue with Replit
      </button>
    </div>
  );
}
