import { useState } from 'react';
import { useLocation } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import {
  useGetCurrentUser, getGetCurrentUserQueryKey, useRequestEmailCode, useVerifyEmailCode,
  useCompleteOnboarding, useDemoLogin, useLogoutUser, type DemoLoginInputPersona, type SessionResponse,
} from '@workspace/api-client-react';
import { PageHeader, Panel, SkeletonBlock, btnPrimary, btnGhost, inputCls, labelCls, errorText } from '@/components/shell';
import { cn } from '@/lib/utils';

const PERSONAS: { id: DemoLoginInputPersona; label: string; note: string }[] = [
  { id: 'brother_guest', label: 'Brother guest', note: 'Sees Brothers + Family' },
  { id: 'sister_guest', label: 'Sister guest', note: 'Sees Sisters + Family' },
  { id: 'sister_host', label: 'Sister host', note: 'Vouched host' },
  { id: 'brother_host', label: 'Brother host', note: 'Vouched host' },
  { id: 'masjid_admin', label: 'Masjid admin', note: 'Issues invite codes' },
  { id: 'admin', label: 'Open Seat admin', note: 'Verifies masjids' },
];

export default function AuthPage() {
  const qc = useQueryClient();
  const [, navigate] = useLocation();
  const { data: session, isLoading } = useGetCurrentUser();
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [devCode, setDevCode] = useState<string | null>(null);
  const [firstName, setFirstName] = useState('');
  const [gender, setGender] = useState<'brother' | 'sister' | ''>('');
  const [adult, setAdult] = useState(false);
  const [err, setErr] = useState('');

  const requestCode = useRequestEmailCode();
  const verify = useVerifyEmailCode();
  const onboard = useCompleteOnboarding();
  const demo = useDemoLogin();
  const logout = useLogoutUser();

  const applySession = (s: SessionResponse) => {
    qc.setQueryData(getGetCurrentUserQueryKey(), s);
    qc.invalidateQueries();
    if (!s.needsOnboarding) navigate('/');
  };

  const user = session?.user ?? null;
  const needsOnboarding = !!session?.needsOnboarding && !!user;

  return (
    <div>
      <PageHeader eyebrow="Account" title={user && !needsOnboarding ? `Salaam, ${user.firstName}` : needsOnboarding ? 'A few details' : 'Sign in'}>
        {!user && 'We email you a one-time code. No passwords, no photos.'}
      </PageHeader>
      <div className="space-y-4 px-4">
        {isLoading ? <SkeletonBlock className="h-48" /> : needsOnboarding ? (
          <Panel>
            <form className="space-y-5" onSubmit={(e) => {
              e.preventDefault(); setErr('');
              if (!firstName.trim() || !gender || !adult) { setErr('Please fill in every field.'); return; }
              onboard.mutate({ data: { firstName: firstName.trim(), gender, isAdult: adult } }, { onSuccess: applySession, onError: (e2) => setErr(errorText(e2)) });
            }}>
              <div><label className={labelCls} htmlFor="fn">First name</label><input id="fn" className={inputCls} value={firstName} maxLength={60} onChange={(e) => setFirstName(e.target.value)} data-testid="input-first-name" /></div>
              <fieldset>
                <legend className={labelCls}>I am a</legend>
                <div className="grid grid-cols-2 gap-2">
                  {(['brother', 'sister'] as const).map((g) => (
                    <label key={g} className={cn('flex h-12 cursor-pointer items-center justify-center rounded-xl border text-sm font-semibold capitalize', gender === g ? 'border-primary bg-primary text-primary-foreground' : 'border-input')}>
                      <input type="radio" name="gender" value={g} checked={gender === g} onChange={() => setGender(g)} className="sr-only" data-testid={`radio-${g}`} />{g}
                    </label>
                  ))}
                </div>
                <p className="mt-2 text-xs text-muted-foreground">Used only to show you tables you're welcome at.</p>
              </fieldset>
              <label className="flex items-start gap-3 text-sm"><input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} className="mt-0.5 h-5 w-5 accent-[hsl(var(--primary))]" data-testid="checkbox-adult" />I am 18 or older.</label>
              {err && <p className="text-sm text-destructive" data-testid="text-error">{err}</p>}
              <button className={btnPrimary} disabled={onboard.isPending} data-testid="button-onboard">{onboard.isPending ? 'Saving...' : 'Continue'}</button>
            </form>
          </Panel>
        ) : user ? (
          <Panel className="space-y-3">
            <p className="text-sm text-muted-foreground" data-testid="text-account">{user.email} · {user.gender === 'sister' ? 'Sister' : 'Brother'}{user.isVouchedHost ? ' · Vouched host' : ''}{user.isAdmin ? ' · Admin' : ''}</p>
            <button className={btnGhost + ' w-full'} disabled={logout.isPending} onClick={() => logout.mutate(undefined, { onSuccess: () => { qc.setQueryData(getGetCurrentUserQueryKey(), { user: null, needsOnboarding: false }); qc.invalidateQueries(); } })} data-testid="button-logout">Sign out</button>
          </Panel>
        ) : (
          <Panel>
            {step === 'email' ? (
              <form className="space-y-4" onSubmit={(e) => {
                e.preventDefault(); setErr('');
                requestCode.mutate({ data: { email: email.trim() } }, {
                  onSuccess: (r) => { setDevCode(r.devCode ?? null); setStep('code'); },
                  onError: (e2) => setErr(errorText(e2)),
                });
              }}>
                <div><label className={labelCls} htmlFor="em">Email</label><input id="em" type="email" required autoComplete="email" className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} data-testid="input-email" /></div>
                {err && <p className="text-sm text-destructive">{err}</p>}
                <button className={btnPrimary} disabled={requestCode.isPending} data-testid="button-request-code">{requestCode.isPending ? 'Sending...' : 'Email me a code'}</button>
              </form>
            ) : (
              <form className="space-y-4" onSubmit={(e) => {
                e.preventDefault(); setErr('');
                verify.mutate({ data: { email: email.trim(), code: code.trim() } }, { onSuccess: applySession, onError: (e2) => setErr(errorText(e2)) });
              }}>
                {devCode && <div className="rounded-xl border border-dashed border-accent/60 bg-accent/10 px-3 py-2 text-xs" data-testid="text-dev-code">Dev helper: your code is <span className="font-mono-ui text-sm">{devCode}</span></div>}
                <div><label className={labelCls} htmlFor="cd">Code sent to {email}</label><input id="cd" inputMode="numeric" autoComplete="one-time-code" minLength={4} maxLength={8} className={cn(inputCls, 'font-mono-ui text-center text-xl tracking-[0.4em]')} value={code} onChange={(e) => setCode(e.target.value)} data-testid="input-code" /></div>
                {err && <p className="text-sm text-destructive">{err}</p>}
                <button className={btnPrimary} disabled={verify.isPending} data-testid="button-verify">{verify.isPending ? 'Checking...' : 'Sign in'}</button>
                <button type="button" className="w-full text-sm text-muted-foreground" onClick={() => { setStep('email'); setCode(''); }} data-testid="button-change-email">Use a different email</button>
              </form>
            )}
          </Panel>
        )}

        <Panel className="bg-secondary/50">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-accent">Quick Demo Accounts</p>
          <p className="mt-1 text-xs text-muted-foreground">For judges and testers. One tap to switch role and check that brothers and sisters only see their own tables.</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {PERSONAS.map((p) => (
              <button key={p.id} disabled={demo.isPending} onClick={() => demo.mutate({ data: { persona: p.id } }, { onSuccess: applySession, onError: (e2) => setErr(errorText(e2)) })}
                className="rounded-xl border border-border bg-card p-3 text-left transition active:scale-[0.98] disabled:opacity-50" data-testid={`button-demo-${p.id}`}>
                <p className="text-sm font-semibold">{p.label}</p><p className="text-[11px] text-muted-foreground">{p.note}</p>
              </button>
            ))}
          </div>
        </Panel>
      </div>
    </div>
  );
}
