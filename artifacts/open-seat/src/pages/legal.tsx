import { useState } from 'react';
import { Link, useLocation } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { ShieldCheck, Lock, Mail, Trash2, Camera, MapPin, FileText, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { useGetCurrentUser } from '@workspace/api-client-react';

export function PrivacyPage() {
  return (
    <div className="mx-auto max-w-2xl px-5 py-10 md:px-0 md:py-14">
      <p className="text-xs font-semibold uppercase tracking-wider text-primary">Privacy Policy</p>
      <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-foreground md:text-4xl">
        Your privacy on Open Seat
      </h1>
      <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
        Effective December 10, 2026 · Open Seat (Mindful Ummah)
      </p>

      <div className="mt-8 space-y-5 text-sm leading-relaxed text-foreground/90">
        <section className="rounded-2xl border border-border bg-card p-5">
          <div className="flex items-center gap-2 font-semibold text-foreground">
            <ShieldCheck className="h-4 w-4 text-primary" />
            <h2>1. Information we collect</h2>
          </div>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-muted-foreground">
            <li>
              <strong className="text-foreground">Account details:</strong> first name, optional last name, email address, adult (18+) confirmation, and brother/sister table preference so we can match you to eligible iftar tables.
            </li>
            <li>
              <strong className="text-foreground">Host details (only if you host):</strong> your masjid vouching code, table details, and home street address. Home addresses are strictly private and revealed only to guests who hold a confirmed seat for that night.
            </li>
            <li>
              <strong className="text-foreground">Safety reports:</strong> if you submit a safety report on a table, we store the report text and related table ID so the Open Seat team and vouching masjid can review it.
            </li>
          </ul>
        </section>

        <section className="rounded-2xl border border-border bg-card p-5">
          <div className="flex items-center gap-2 font-semibold text-foreground">
            <MapPin className="h-4 w-4 text-primary" />
            <h2>2. Location &amp; camera permissions</h2>
          </div>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-muted-foreground">
            <li>
              <strong className="text-foreground">Approximate location:</strong> when you grant location permission on iOS, Android, or web, coordinates are rounded to ~1 km before leaving the device or querying nearby tables and are never stored in our database. Home pins on the map are snapped to an approximate ~1 km grid cell.
            </li>
            <li>
              <strong className="text-foreground">Camera:</strong> used solely by hosts and masjid volunteers on the &ldquo;At the door&rdquo; screen to scan a guest&rsquo;s QR seat pass. Camera frames are processed on-device and are never recorded, stored, or uploaded.
            </li>
          </ul>
        </section>

        <section className="rounded-2xl border border-border bg-card p-5">
          <div className="flex items-center gap-2 font-semibold text-foreground">
            <Lock className="h-4 w-4 text-primary" />
            <h2>3. What we never collect or do</h2>
          </div>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-muted-foreground">
            <li>No profile photos are collected, stored, or displayed.</li>
            <li>We do not sell your personal data, run third-party ad networks, or track you across other apps or websites (no IDFA / advertising tracking).</li>
            <li>Passwords are hashed with scrypt and unique per-user salts; we never store plaintext passwords.</li>
          </ul>
        </section>

        <section className="rounded-2xl border border-border bg-card p-5">
          <div className="flex items-center gap-2 font-semibold text-foreground">
            <Camera className="h-4 w-4 text-primary" />
            <h2>4. Third-party services</h2>
          </div>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-muted-foreground">
            <li>
              <strong className="text-foreground">PayGood &amp; LaunchGood:</strong> handle virtual seat sponsorships and masjid iftar night gifts. Open Seat never sees or stores your card number; we store only pledge amount, currency, sponsor display name, and receipt status.
            </li>
            <li>
              <strong className="text-foreground">AlAdhan &amp; OpenStreetMap:</strong> prayer times are looked up using coordinates rounded to 0.1&deg; (~10 km), and place search uses city/neighborhood names only — street addresses are never sent to external map services.
            </li>
          </ul>
        </section>

        <section className="rounded-2xl border border-border bg-card p-5">
          <div className="flex items-center gap-2 font-semibold text-foreground">
            <Trash2 className="h-4 w-4 text-primary" />
            <h2>5. Adults only (18+), retention &amp; deletion</h2>
          </div>
          <p className="mt-3 text-muted-foreground">
            Open Seat accounts are restricted to adults aged 18 and older (children attend iftar only as part of a parent&rsquo;s family claim). We do not knowingly collect personal information from anyone under 18.
          </p>
          <p className="mt-2 text-muted-foreground">
            You may permanently delete your account at any time inside the mobile app (Account &rarr; Delete account) or online at{' '}
            <Link href="/delete-account" className="font-medium text-primary underline">
              /delete-account
            </Link>
            . Account deletion immediately cancels active seat claims, removes your profile, password hash, and host records, and signs you out.
          </p>
        </section>

        <section className="rounded-2xl border border-border bg-card p-5">
          <div className="flex items-center gap-2 font-semibold text-foreground">
            <Mail className="h-4 w-4 text-primary" />
            <h2>6. Contact</h2>
          </div>
          <p className="mt-3 text-muted-foreground">
            Questions or privacy requests? Email{' '}
            <a className="font-medium text-primary underline" href="mailto:support@openseat.app">
              support@openseat.app
            </a>
            . See also our{' '}
            <Link href="/terms" className="font-medium text-primary underline">
              Terms of Use
            </Link>{' '}
            and{' '}
            <Link href="/support" className="font-medium text-primary underline">
              Support page
            </Link>
            .
          </p>
        </section>
      </div>
    </div>
  );
}

export function TermsPage() {
  return (
    <div className="mx-auto max-w-2xl px-5 py-10 md:px-0 md:py-14">
      <p className="text-xs font-semibold uppercase tracking-wider text-primary">Terms of Use</p>
      <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-foreground md:text-4xl">
        Community rules &amp; terms
      </h1>
      <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
        Effective December 10, 2026 · Open Seat (Mindful Ummah)
      </p>

      <div className="mt-8 space-y-5 text-sm leading-relaxed text-muted-foreground">
        <section className="rounded-2xl border border-border bg-card p-5">
          <div className="flex items-center gap-2 font-semibold text-foreground">
            <FileText className="h-4 w-4 text-primary" />
            <h2>1. Eligibility &amp; respectful conduct</h2>
          </div>
          <ul className="mt-3 list-disc space-y-2 pl-5">
            <li>You must be at least 18 years old to create an account, claim a seat, or host a table.</li>
            <li>Respect table eligibility rules (Brothers tables, Sisters tables, and Family tables for parties of 2+). Brother/Sister selection is set once at sign-up to protect privacy and safety.</li>
            <li>Never share a host&rsquo;s private street address or contact details with anyone outside your confirmed claim.</li>
          </ul>
        </section>

        <section className="rounded-2xl border border-border bg-card p-5">
          <h2 className="font-semibold text-foreground">2. Masjid vouching &amp; hosting</h2>
          <p className="mt-2">
            Every home host must be vouched for by a verified local masjid or directly by the Open Seat team. Hosts are responsible for accurately listing food, accessibility, and dietary notes and honoring confirmed guests. Open Seat is a community coordination platform and does not prepare food or inspect private homes.
          </p>
        </section>

        <section className="rounded-2xl border border-border bg-card p-5">
          <h2 className="font-semibold text-foreground">3. Charitable gifts (Sadaqah)</h2>
          <p className="mt-2">
            Virtual seat sponsorships and masjid iftar calendar contributions are voluntary charitable gifts processed through PayGood or LaunchGood. Open Seat does not charge a platform fee on gifts and does not hold payment card data.
          </p>
        </section>

        <section className="rounded-2xl border border-border bg-card p-5">
          <h2 className="font-semibold text-foreground">4. Moderation &amp; account termination</h2>
          <p className="mt-2">
            We may suspend or remove accounts that violate safety rules, misrepresent eligibility, or receive confirmed safety reports. You may delete your own account at any time at{' '}
            <Link href="/delete-account" className="font-medium text-primary underline">
              /delete-account
            </Link>
            . Questions? Contact{' '}
            <a className="font-medium text-primary underline" href="mailto:support@openseat.app">
              support@openseat.app
            </a>
            .
          </p>
        </section>
      </div>
    </div>
  );
}

export function SupportPage() {
  return (
    <div className="mx-auto max-w-2xl px-5 py-10 md:px-0 md:py-14">
      <p className="text-xs font-semibold uppercase tracking-wider text-primary">Support</p>
      <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-foreground md:text-4xl">
        Help &amp; Safety
      </h1>
      <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
        Need help claiming a seat, vouching a masjid, or reporting a safety concern?
      </p>

      <div className="mt-8 space-y-5 text-sm leading-relaxed text-muted-foreground">
        <section className="rounded-2xl border border-border bg-card p-5">
          <h2 className="font-semibold text-foreground">Contact the Open Seat team</h2>
          <p className="mt-2">
            Email{' '}
            <a className="font-medium text-primary underline" href="mailto:support@openseat.app">
              support@openseat.app
            </a>{' '}
            and we will respond within 24 hours.
          </p>
        </section>

        <section className="rounded-2xl border border-border bg-card p-5">
          <h2 className="font-semibold text-foreground">Reporting a safety issue</h2>
          <p className="mt-2">
            Every table page includes an in-app <strong className="text-foreground">Report a concern</strong> button. Reports are reviewed by the Open Seat team and the vouching masjid.
          </p>
        </section>

        <section className="rounded-2xl border border-border bg-card p-5">
          <h2 className="font-semibold text-foreground">Masjid onboarding &amp; account deletion</h2>
          <p className="mt-2">
            To verify a masjid or request host vouching, open the Host tab in the app or email{' '}
            <a className="font-medium text-primary underline" href="mailto:support@openseat.app">
              support@openseat.app
            </a>
            . You can delete your account in the mobile app or on the web at{' '}
            <Link href="/delete-account" className="font-medium text-primary underline">
              Delete account
            </Link>
            . Read our{' '}
            <Link href="/privacy" className="font-medium text-primary underline">
              Privacy Policy
            </Link>{' '}
            and{' '}
            <Link href="/terms" className="font-medium text-primary underline">
              Terms of Use
            </Link>
            .
          </p>
        </section>
      </div>
    </div>
  );
}

export function DeleteAccountPage() {
  const { data } = useGetCurrentUser({ query: { retry: false } });
  const user = data?.user ?? null;
  const queryClient = useQueryClient();
  const [, setLocation] = useLocation();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleDelete = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}api/auth/account`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? 'Could not delete account. Please try again.');
      }
      await queryClient.resetQueries();
      setDone(true);
      setConfirming(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete account.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl px-5 py-10 md:px-0 md:py-14">
      <p className="text-xs font-semibold uppercase tracking-wider text-primary">Account &amp; Data Deletion</p>
      <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-foreground md:text-4xl">
        Delete your Open Seat account
      </h1>
      <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
        You can permanently delete your account and associated personal data at any time.
      </p>

      <div className="mt-8 space-y-5 text-sm leading-relaxed text-muted-foreground">
        <section className="rounded-2xl border border-border bg-card p-5">
          <h2 className="font-semibold text-foreground">What gets deleted immediately</h2>
          <ul className="mt-3 list-disc space-y-1.5 pl-5">
            <li>Your profile (name, email, gender preference) and password hash</li>
            <li>Any active host profile, private home address, and host vouching requests</li>
            <li>Any active seat claims (your seats are returned to the host&rsquo;s table)</li>
            <li>All active web and mobile sessions</li>
          </ul>
        </section>

        {done ? (
          <section className="rounded-2xl border border-primary/30 bg-primary/5 p-5 text-foreground">
            <div className="flex items-center gap-2 font-semibold text-primary">
              <CheckCircle2 className="h-5 w-5" />
              <h2>Your account has been deleted</h2>
            </div>
            <p className="mt-2 text-muted-foreground">
              Your profile, credentials, and active sessions have been removed.
            </p>
            <button
              type="button"
              onClick={() => setLocation('/')}
              className="mt-4 inline-flex h-10 items-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground"
            >
              Return home
            </button>
          </section>
        ) : user ? (
          <section className="rounded-2xl border border-destructive/30 bg-card p-5">
            <div className="flex items-center gap-2 font-semibold text-destructive">
              <AlertTriangle className="h-4 w-4" />
              <h2>Signed in as {user.firstName || user.email}</h2>
            </div>
            <p className="mt-2">
              This action is permanent and cannot be undone.
            </p>
            {error ? <p className="mt-2 font-medium text-destructive">{error}</p> : null}
            {!confirming ? (
              <button
                type="button"
                onClick={() => setConfirming(true)}
                className="mt-4 inline-flex h-11 items-center gap-2 rounded-xl border border-destructive/40 bg-destructive/10 px-4 text-sm font-semibold text-destructive hover:bg-destructive/15"
              >
                <Trash2 className="h-4 w-4" />
                Delete my account
              </button>
            ) : (
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleDelete()}
                  className="inline-flex h-11 items-center gap-2 rounded-xl bg-destructive px-4 text-sm font-semibold text-destructive-foreground disabled:opacity-50"
                >
                  {busy ? 'Deleting…' : 'Yes, permanently delete'}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirming(false)}
                  className="inline-flex h-11 items-center rounded-xl border border-border px-4 text-sm font-semibold text-foreground"
                >
                  Cancel
                </button>
              </div>
            )}
          </section>
        ) : (
          <section className="rounded-2xl border border-border bg-card p-5">
            <h2 className="font-semibold text-foreground">How to delete your account</h2>
            <ul className="mt-3 list-disc space-y-2 pl-5">
              <li>
                <strong className="text-foreground">In the iOS or Android app:</strong> open <strong className="text-foreground">Account &rarr; Delete account</strong>.
              </li>
              <li>
                <strong className="text-foreground">On the web:</strong>{' '}
                <Link href="/auth" className="font-medium text-primary underline">
                  sign in here
                </Link>{' '}
                and return to this page to delete your account immediately.
              </li>
              <li>
                <strong className="text-foreground">By email:</strong> send a request from your account email address to{' '}
                <a className="font-medium text-primary underline" href="mailto:support@openseat.app?subject=Delete%20my%20Open%20Seat%20account">
                  support@openseat.app
                </a>{' '}
                and we will complete removal within 48 hours.
              </li>
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
