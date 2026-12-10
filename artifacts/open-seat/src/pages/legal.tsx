import { Link } from 'wouter';
import { ShieldCheck, Lock, Mail, Trash2 } from 'lucide-react';

export function PrivacyPage() {
  return (
    <div className="mx-auto max-w-2xl px-5 py-10 md:px-0 md:py-14">
      <p className="text-xs font-semibold uppercase tracking-wider text-primary">Privacy Policy</p>
      <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-foreground md:text-4xl">
        Your privacy on Open Seat
      </h1>
      <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
        Effective December 10, 2026 · Open Seat by Mindful Ummah
      </p>

      <div className="mt-8 space-y-6 text-sm leading-relaxed text-foreground/90">
        <section className="rounded-2xl border border-border bg-card p-5">
          <div className="flex items-center gap-2 font-semibold text-foreground">
            <ShieldCheck className="h-4 w-4 text-primary" />
            <h2>What we collect</h2>
          </div>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-muted-foreground">
            <li>Account details you provide: first name, optional last name, email address, adult (18+) confirmation, and brother/sister table preference.</li>
            <li>No profile photos are collected, stored, or displayed.</li>
            <li>Approximate location: when you tap Locate or open Tonight on mobile, coordinates are rounded to ~1 km for finding nearby tables and Maghrib time and are not stored in our database.</li>
            <li>Host addresses are kept strictly private and shown only to guests with a confirmed seat for that night. Home pins on the map are snapped to an approximate ~1 km grid cell.</li>
          </ul>
        </section>

        <section className="rounded-2xl border border-border bg-card p-5">
          <div className="flex items-center gap-2 font-semibold text-foreground">
            <Lock className="h-4 w-4 text-primary" />
            <h2>Payments & third-party services</h2>
          </div>
          <p className="mt-3 text-muted-foreground">
            Virtual seat sponsorships and masjid iftar night gifts are processed via PayGood and LaunchGood. Open Seat never stores credit card numbers; we record only your pledge amount, currency, and receipt status. Prayer times may be fetched from AlAdhan using coordinates rounded to 0.1° (~10 km).
          </p>
        </section>

        <section className="rounded-2xl border border-border bg-card p-5">
          <div className="flex items-center gap-2 font-semibold text-foreground">
            <Trash2 className="h-4 w-4 text-primary" />
            <h2>Deleting your account</h2>
          </div>
          <p className="mt-3 text-muted-foreground">
            You can permanently delete your account at any time in the mobile app under Account → Delete account. Deleting your account cancels active seat claims, removes your credentials and profile data, and signs you out immediately.
          </p>
        </section>

        <section className="rounded-2xl border border-border bg-card p-5">
          <div className="flex items-center gap-2 font-semibold text-foreground">
            <Mail className="h-4 w-4 text-primary" />
            <h2>Contact</h2>
          </div>
          <p className="mt-3 text-muted-foreground">
            Questions about privacy or data removal? Reach us at{' '}
            <a className="font-medium text-primary underline" href="mailto:support@openseat.app">
              support@openseat.app
            </a>{' '}
            or visit our{' '}
            <Link href="/support" className="font-medium text-primary underline">
              Support page
            </Link>.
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
            Every table page includes an in-app <strong>Report a concern</strong> button. Reports are reviewed by the Open Seat team and the vouching masjid.
          </p>
        </section>

        <section className="rounded-2xl border border-border bg-card p-5">
          <h2 className="font-semibold text-foreground">Masjid onboarding &amp; account deletion</h2>
          <p className="mt-2">
            To verify a masjid or request host vouching, open the Host tab in the app or email{' '}
            <a className="font-medium text-primary underline" href="mailto:support@openseat.app">
              support@openseat.app
            </a>
            . To delete your account, open Account → Delete account in the mobile app. Read our{' '}
            <Link href="/privacy" className="font-medium text-primary underline">
              Privacy Policy
            </Link>.
          </p>
        </section>
      </div>
    </div>
  );
}
