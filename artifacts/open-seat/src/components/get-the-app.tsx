import { useEffect, type ComponentType, type ReactNode } from 'react';
import { SiAndroid, SiApple } from 'react-icons/si';
import { Clock, QrCode, Globe2 } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Beta links for the native apps. Set them as VITE_IOS_TESTFLIGHT_URL and VITE_ANDROID_BETA_URL
 * (Replit Secrets) or fill them in here. A missing link shows the button as "coming soon".
 */
const IOS_TESTFLIGHT_URL: string = import.meta.env.VITE_IOS_TESTFLIGHT_URL || 'https://testflight.apple.com/join/rkZ2W7Sz';
const ANDROID_BETA_URL: string = import.meta.env.VITE_ANDROID_BETA_URL ?? '';

const img = (name: string) => `${import.meta.env.BASE_URL}images/app/${name}`;

const FEATURES = [
  { icon: Clock, text: 'Maghrib for wherever you are, from your phone’s location' },
  { icon: QrCode, text: 'Your seat pass as a QR code to hold up at the door' },
  { icon: Globe2, text: 'Tonight’s tables on a globe you can spin' },
];

/** Every main screen of the app, captured from the iPhone build. */
const SCREENS = [
  { file: 'ios-seats.webp', title: 'Seats near you', text: 'Tonight’s tables you can join, by city.', alt: 'The Seats tab: a list of tonight’s iftar tables in New York with their time and open seats' },
  { file: 'ios-map.webp', title: 'The map', text: 'Every open table and masjid iftar around you.', alt: 'The map: open tables around Fairfax, Virginia, with seat counts on each pin' },
  { file: 'ios-table.webp', title: 'A table', text: 'The food, iftar time and who vouched for the host.', alt: 'A table at Southwest Houston Community Masjid: iftar 5:23 PM, 51 of 79 seats left, and the seat pass' },
  { file: 'ios-post.webp', title: 'Set a table', text: 'Open seats at your own iftar in under a minute.', alt: 'The Post a table form: table type, date, iftar time, seats and what is on the table' },
  { file: 'ios-door.webp', title: 'At the door', text: 'Scan a guest’s pass, or type their code.', alt: 'The At the door screen: scan a seat pass with the camera or type its code' },
  { file: 'ios-give.webp', title: 'Give', text: 'Sponsor a seat abroad or at your masjid.', alt: 'The Give tab: virtual seats at partner masjids in Uganda, California and Sudan' },
];

function BetaButton({
  href,
  icon: Icon,
  small,
  big,
  testId,
}: {
  href: string;
  icon: ComponentType<{ className?: string }>;
  small: string;
  big: string;
  testId: string;
}) {
  const body = (
    <>
      <Icon className="h-7 w-7 shrink-0" />
      <span className="flex flex-col text-left leading-tight">
        <span className="text-[12px] font-medium opacity-75">{href ? small : 'Coming soon for'}</span>
        <span className="text-[17px] font-semibold">{big}</span>
      </span>
    </>
  );
  const base = 'inline-flex min-h-[56px] items-center gap-3 rounded-2xl px-5 transition-[transform,background-color,border-color] duration-150';
  if (!href) {
    return (
      <span className={cn(base, 'cursor-default border border-white/15 text-white/60')} data-testid={testId} aria-disabled="true">
        {body}
      </span>
    );
  }
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(base, 'bg-white text-[hsl(188_60%_10%)] hover:-translate-y-0.5 hover:bg-[hsl(150_14%_94%)] active:translate-y-0 active:scale-[0.98]')}
      data-testid={testId}
    >
      {body}
    </a>
  );
}

/** An iPhone 17 Pro: titanium band, Dynamic Island, the real app screen inside. */
function IPhone({ src, alt, className }: { src: string; alt: string; className?: string }) {
  return (
    <div className={cn('relative rounded-[16%/7.4%] bg-[#1b2022] p-[3.2%] shadow-[0_50px_90px_-35px_rgba(0,0,0,.85),inset_0_0_0_1.5px_#58656a]', className)}>
      <div className="relative aspect-[1206/2622] overflow-hidden rounded-[13.5%/6.2%] bg-black">
        <img src={src} alt={alt} loading="lazy" decoding="async" className="h-full w-full object-cover text-transparent" />
        <span aria-hidden className="absolute left-1/2 top-[1.3%] h-[4.2%] w-[31%] -translate-x-1/2 rounded-full bg-black" />
      </div>
    </div>
  );
}

/** A Pixel 9 Pro: flat band, centred punch-hole camera, the real app screen inside. */
function Pixel({ src, alt, className }: { src: string; alt: string; className?: string }) {
  return (
    <div className={cn('relative rounded-[12%/5.4%] bg-[#262b2d] p-[2.9%] shadow-[0_50px_90px_-35px_rgba(0,0,0,.85),inset_0_0_0_1.5px_#4d585c]', className)}>
      <div className="relative aspect-[1280/2856] overflow-hidden rounded-[9.5%/4.3%] bg-black">
        <img src={src} alt={alt} loading="lazy" decoding="async" className="h-full w-full object-cover text-transparent" />
        <span aria-hidden className="absolute left-1/2 top-[1.25%] aspect-square w-[4.4%] -translate-x-1/2 rounded-full bg-black" />
      </div>
    </div>
  );
}

function Feature({ icon: Icon, children }: { icon: ComponentType<{ className?: string }>; children: ReactNode }) {
  return (
    <li className="flex items-start gap-3 text-[15px] leading-snug text-white/85">
      <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-white/10 text-[hsl(var(--sun))]">
        <Icon className="h-4 w-4" />
      </span>
      <span className="pt-1.5">{children}</span>
    </li>
  );
}

/** Home page band: the native iPhone and Android apps, with their beta links. */
export function GetTheApp() {
  // "Get the app" in the nav links to /#app; the band renders after load, so scroll to it here
  useEffect(() => {
    if (window.location.hash !== '#app') return;
    // Wait for the hero above to settle (data and art load in), then jump
    const t = window.setTimeout(() => document.getElementById('app')?.scrollIntoView({ block: 'start' }), 400);
    return () => window.clearTimeout(t);
  }, []);
  return (
    <section id="app" aria-labelledby="app-heading" className="mt-14 scroll-mt-24 px-5 md:mt-20 md:px-0">
      <div className="relative overflow-hidden rounded-3xl bg-[hsl(188_60%_8%)] text-[hsl(150_14%_97%)]">
        <div aria-hidden className="absolute inset-0 bg-[radial-gradient(ellipse_at_78%_18%,hsl(36_88%_60%/0.20),transparent_55%),radial-gradient(ellipse_at_10%_110%,hsl(187_55%_30%/0.45),transparent_60%)]" />
        <div className="relative grid grid-cols-1 items-center gap-12 px-6 py-10 md:px-10 md:py-14 lg:grid-cols-12 lg:gap-8 lg:px-14 lg:py-16">
          <div className="lg:col-span-5">
            <div className="flex items-center gap-4">
              <img
                src={img('app-icon.webp')}
                alt="The Open Seat app icon: a lantern lit inside a green arched doorway"
                width={64}
                height={64}
                className="h-16 w-16 shrink-0 shadow-[0_12px_30px_-10px_rgba(0,0,0,.7)]"
              />
              <p className="flex items-center gap-2 text-[14px] font-semibold text-[hsl(var(--sun))]">
                <span className="h-1.5 w-1.5 rounded-full bg-[hsl(var(--sun))]" aria-hidden />
                Now on iPhone and Android
              </p>
            </div>
            <h2 id="app-heading" className="font-display mt-3 text-[2.1rem] leading-[1.05] md:text-[2.9rem]">
              The Open Seat app, for the walk to iftar
            </h2>
            <p className="mt-4 max-w-md text-[16px] leading-relaxed text-white/75">
              The same tables and the same masjid vouching as this site, built for your phone.
            </p>
            <ul className="mt-6 flex flex-col gap-3">
              {FEATURES.map((f) => (
                <Feature key={f.text} icon={f.icon}>{f.text}</Feature>
              ))}
            </ul>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <BetaButton href={IOS_TESTFLIGHT_URL} icon={SiApple} small="Join the iPhone beta on" big="TestFlight" testId="link-app-ios" />
              <BetaButton href={ANDROID_BETA_URL} icon={SiAndroid} small="Join the beta on" big="Android" testId="link-app-android" />
            </div>
            <p className="mt-3 text-[13px] text-white/60">On iPhone, install Apple’s TestFlight app first, then open the link.</p>
          </div>

          <div className="lg:col-span-7">
            <div className="relative mx-auto flex max-w-[34rem] items-end justify-center">
              <Pixel
                src={img('android-pass.webp')}
                alt="Open Seat on an Android phone, showing a seat pass with its QR code"
                className="relative z-0 -mr-10 mb-10 w-[46%] sm:-mr-12"
              />
              <IPhone
                src={img('iphone-tonight.webp')}
                alt="Open Seat on an iPhone, showing tonight’s Maghrib time, open seats, your seat for tonight and the globe"
                className="relative z-10 w-[50%]"
              />
            </div>
          </div>
        </div>

        <div className="relative border-t border-white/10 px-6 pb-12 pt-10 md:px-10 lg:px-14 lg:pb-16">
          <h3 className="font-display text-[1.6rem] leading-tight md:text-[2rem]">Inside the app</h3>
          <ul className="mt-8 grid grid-cols-2 gap-x-5 gap-y-10 md:grid-cols-3 xl:grid-cols-6" data-testid="app-screens">
            {SCREENS.map((sc) => (
              <li key={sc.file} className="flex flex-col">
                <p className="text-[15px] font-semibold">{sc.title}</p>
                <p className="mt-1 text-[13px] leading-snug text-white/65">{sc.text}</p>
                <div className="mt-auto pt-4">
                  <IPhone src={img(sc.file)} alt={sc.alt} className="mx-auto w-full max-w-[220px]" />
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
