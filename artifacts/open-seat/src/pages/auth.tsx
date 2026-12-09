import { useEffect, useState } from 'react';
import { useLocation } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@workspace/replit-auth-web';
import {
  useGetCurrentUser,
  getGetCurrentUserQueryKey,
  useCompleteOnboarding,
  useDemoLogin,
  type DemoLoginInputPersona,
  type SessionResponse,
} from '@workspace/api-client-react';
import { DuskTableHero } from '@/cinema';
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
  const { isLoading: authLoading, login, logout } = useAuth();
  const { data: session, isLoading: profileLoading } = useGetCurrentUser();
  const [firstName, setFirstName] = useState('');
  const [gender, setGender] = useState<'brother' | 'sister' | ''>('');
  const [adult, setAdult] = useState(false);
  const [err, setErr] = useState('');

  const onboard = useCompleteOnboarding();
  const demo = useDemoLogin();

  const user = session?.user ?? null;
  const needsOnboarding = !!session?.needsOnboarding && !!user;
  const isLoading = authLoading || profileLoading;

  useEffect(() => {
    if (user?.firstName && !firstName) {
      setFirstName(user.firstName);
    }
  }, [user?.firstName, firstName]);

  const applySession = (s: SessionResponse) => {
    qc.setQueryData(getGetCurrentUserQueryKey(), s);
    qc.invalidateQueries();
    if (!s.needsOnboarding) navigate('/');
  };

  return (
    <div>
      <PageHeader
        eyebrow="Account"
        title={user && !needsOnboarding ? `Salaam, ${user.firstName}` : needsOnboarding ? 'A few details' : 'Log in'}
      >
        {!user && 'Sign in to claim a seat or host a table tonight. No profile photos.'}
      </PageHeader>
      <div className="grid grid-cols-1 gap-4 px-4 md:px-0 lg:grid-cols-12 lg:gap-8">
        <div className="space-y-4 lg:col-span-5">
          {isLoading ? (
          <SkeletonBlock className="h-44" />
        ) : needsOnboarding ? (
          <Panel>
            <form
              className="space-y-5"
              onSubmit={(e) => {
                e.preventDefault();
                setErr('');
                if (!firstName.trim() || !gender || !adult) {
                  setErr('Please fill in every field.');
                  return;
                }
                onboard.mutate(
                  { data: { firstName: firstName.trim(), gender, isAdult: adult } },
                  { onSuccess: applySession, onError: (e2) => setErr(errorText(e2)) },
                );
              }}
            >
              <div>
                <label className={labelCls} htmlFor="fn">First name</label>
                <input
                  id="fn"
                  className={inputCls}
                  value={firstName}
                  maxLength={60}
                  onChange={(e) => setFirstName(e.target.value)}
                  data-testid="input-first-name"
                />
              </div>
              <fieldset>
                <legend className={labelCls}>I am a</legend>
                <div className="grid grid-cols-2 gap-2">
                  {(['brother', 'sister'] as const).map((g) => (
                    <label
                      key={g}
                      className={cn(
                        'flex h-12 cursor-pointer items-center justify-center rounded-xl border text-sm font-semibold capitalize',
                        gender === g ? 'border-primary bg-primary text-primary-foreground' : 'border-input',
                      )}
                    >
                      <input
                        type="radio"
                        name="gender"
                        value={g}
                        checked={gender === g}
                        onChange={() => setGender(g)}
                        className="sr-only"
                        data-testid={`radio-${g}`}
                      />
                      {g}
                    </label>
                  ))}
                </div>
                <p className="mt-2 text-xs text-muted-foreground">
                  Used only to show you tables you're welcome at.
                </p>
              </fieldset>
              <label className="flex items-start gap-3 text-sm">
                <input
                  type="checkbox"
                  checked={adult}
                  onChange={(e) => setAdult(e.target.checked)}
                  className="mt-0.5 h-5 w-5 accent-[hsl(var(--primary))]"
                  data-testid="checkbox-adult"
                />
                I am 18 or older.
              </label>
              {err && (
                <p className="text-sm text-destructive" data-testid="text-error">
                  {err}
                </p>
              )}
              <button className={btnPrimary} disabled={onboard.isPending} data-testid="button-onboard">
                {onboard.isPending ? 'Saving...' : 'Continue'}
              </button>
            </form>
          </Panel>
        ) : user ? (
          <Panel className="space-y-3">
            <p className="text-sm text-muted-foreground" data-testid="text-account">
              {user.email} · {user.gender === 'sister' ? 'Sister' : 'Brother'}
              {user.isVouchedHost ? ' · Vouched host' : ''}
              {user.isAdmin ? ' · Admin' : ''}
            </p>
            <button
              className={btnGhost + ' w-full'}
              onClick={logout}
              data-testid="button-logout"
            >
              Log out
            </button>
          </Panel>
        ) : (
          <Panel className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Continue with your account to claim a seat or post a masjid-vouched table.
            </p>
            <button className={btnPrimary} onClick={login} data-testid="button-login">
              Log in
            </button>
          </Panel>
        )}


        <Panel className="bg-secondary/50">
          <p className="text-[13px] font-semibold text-accent">
            Quick Demo Accounts
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            For judges and testers. One tap to switch role and check that brothers and sisters only see their own tables.
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {PERSONAS.map((p) => (
              <button
                key={p.id}
                disabled={demo.isPending}
                onClick={() =>
                  demo.mutate(
                    { data: { persona: p.id } },
                    { onSuccess: applySession, onError: (e2) => setErr(errorText(e2)) },
                  )
                }
                className="lift min-h-[56px] rounded-xl border border-border bg-card p-3 text-left hover:border-primary/30 active:scale-[0.98] disabled:opacity-50"
                data-testid={`button-demo-${p.id}`}
              >
                <p className="text-sm font-semibold">{p.label}</p>
                <p className="text-[11px] text-muted-foreground">{p.note}</p>
              </button>
            ))}
          </div>
        </Panel>
        </div>

        <div className="hidden lg:col-span-7 lg:block">
          <div className="relative aspect-[5/4] overflow-hidden rounded-3xl bg-[hsl(188_60%_8%)]">
            <DuskTableHero className="absolute inset-0" />
            <div className="pointer-events-none absolute inset-x-5 bottom-5 rounded-xl bg-[hsl(188_60%_8%/0.6)] px-5 py-4 text-[hsl(150_14%_97%)] backdrop-blur-md">
              <p className="font-display text-[1.35rem]">No one should break their fast alone.</p>
              <p className="mt-1 text-[14px] text-[hsl(150_14%_97%/0.8)]">Brothers, Sisters or Family tables. Masjid-vouched hosts. Addresses private until your seat is confirmed.</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
