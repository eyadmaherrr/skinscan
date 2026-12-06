import { isLiveSite, readAnalyticsConsent } from './cookie-consent';

/**
 * Google Analytics 4 in the browser, in the same property as
 * drmahermahmoud.com (website lib/analytics.ts) so SkinScan appears in the
 * clinic's reports.
 *
 * NEXT_PUBLIC_GA_MEASUREMENT_ID must be SkinScan's OWN web data stream with
 * Enhanced measurement turned OFF — never the website's stream. Enhanced
 * measurement runs inside gtag.js where this code cannot filter it: it would
 * send outbound link addresses (the Open Beauty Facts source link contains the
 * product's barcode), search terms read from the address (?q=…), and form and
 * file-download details. Verified 2026-12-06 on a local production build.
 *
 * Loaded only after the visitor accepts analytics in the cookie banner, only
 * on the live site, and only when NEXT_PUBLIC_GA_MEASUREMENT_ID is set.
 *
 * Privacy (docs/PRIVACY.md):
 * - Page views are sent by us, with the page path only: no query string or
 *   fragment (sign-in return addresses), never the photo or results.
 * - Events are the same reason codes and counts as PostHog (lib/posthog.ts
 *   trackEvent calls gaEvent); nothing medical, no names or barcodes.
 * - Google Signals and ad personalisation are off.
 * - Cookies (_ga, _ga_*) are set on skinscan.drmahermahmoud.com only, not
 *   the whole domain, so this site's "Essential only" can delete them without
 *   touching the clinic website's cookies (its consent is separate).
 * Hosts must stay in step with the CSP in next.config.ts.
 */

export const GA_MEASUREMENT_ID = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID || '';

type Gtag = (...args: unknown[]) => void;
type GaWindow = Window & { dataLayer?: unknown[]; gtag?: Gtag } & Record<string, unknown>;

interface GaState {
  loaded: boolean;
  enabled: boolean;
  lastPath: string;
}

function state(): GaState {
  const holder = globalThis as unknown as { __skinScanGA?: GaState };
  holder.__skinScanGA ??= { loaded: false, enabled: false, lastPath: '' };
  return holder.__skinScanGA;
}

/** The current page without query string or fragment. */
function pageLocation(): string {
  return `${window.location.origin}${window.location.pathname}`;
}

/** The referring page without query string or fragment ('' if none or unreadable). */
function referrerWithoutQuery(): string {
  try {
    if (!document.referrer) return '';
    const url = new URL(document.referrer);
    return `${url.origin}${url.pathname}`;
  } catch {
    return '';
  }
}

export function loadGoogleAnalytics(): void {
  if (!GA_MEASUREMENT_ID || !isLiveSite()) return;
  const s = state();
  const w = window as unknown as GaWindow;
  // Re-enable after an earlier "Essential only" on this page view.
  w[`ga-disable-${GA_MEASUREMENT_ID}`] = false;
  s.enabled = true;
  if (s.loaded) return;
  s.loaded = true;

  w.dataLayer = w.dataLayer || [];
  // gtag.js expects the `arguments` object itself on the data layer.
  w.gtag = function gtag() {
    // eslint-disable-next-line prefer-rest-params
    w.dataLayer!.push(arguments);
  };
  w.gtag('js', new Date());
  w.gtag('config', GA_MEASUREMENT_ID, {
    send_page_view: false,
    page_location: pageLocation(),
    page_referrer: referrerWithoutQuery(),
    cookie_domain: window.location.hostname,
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
  });

  const script = document.createElement('script');
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(GA_MEASUREMENT_ID)}`;
  document.head.appendChild(script);

  gaPageView();
}

/** Send one page view for the current path (called on load and on each route change). */
export function gaPageView(): void {
  const s = state();
  const w = window as unknown as GaWindow;
  if (!s.enabled || !w.gtag) return;
  const location = pageLocation();
  if (location === s.lastPath) return;
  // After a client-side navigation the referrer is our previous page (path only).
  const referrer = s.lastPath || referrerWithoutQuery();
  s.lastPath = location;
  w.gtag('event', 'page_view', { page_location: location, page_referrer: referrer, page_title: document.title });
}

/** A product event, already privacy-safe (see lib/posthog.ts). GA4 event names allow no "$". */
export function gaEvent(event: string, props?: Record<string, string | number | boolean | null>): void {
  if (event.startsWith('$')) return;
  const s = state();
  // A page's event can come before the layout's consent effect; if the visitor already said yes, start GA here.
  if (typeof window === 'undefined') return;
  if (!s.enabled && readAnalyticsConsent() === 'granted') loadGoogleAnalytics();
  const w = window as unknown as GaWindow;
  if (!s.enabled || !w.gtag) return;
  try {
    w.gtag('event', event, props ?? {});
  } catch {
    // Analytics must never break the page.
  }
}

/** Stop sending data and remove this site's analytics cookies (_ga, _ga_*). */
export function disableGoogleAnalytics(): void {
  const s = state();
  s.enabled = false;
  s.lastPath = '';
  if (!GA_MEASUREMENT_ID) return;
  (window as unknown as GaWindow)[`ga-disable-${GA_MEASUREMENT_ID}`] = true;
  const host = window.location.hostname;
  for (const name of document.cookie.split(';').map((c) => c.trim().split('=')[0])) {
    if (name !== '_ga' && !name.startsWith('_ga_')) continue;
    for (const domain of ['', host, `.${host}`]) {
      document.cookie = `${name}=; Max-Age=0; path=/${domain ? `; domain=${domain}` : ''}`;
    }
  }
}
