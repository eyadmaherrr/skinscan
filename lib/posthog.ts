import type { PostHog } from 'posthog-js';
import { isLiveSite, readAnalyticsConsent } from './cookie-consent';
import { gaEvent } from './google-analytics';

/**
 * PostHog product analytics in the browser, the same project and rules as
 * drmahermahmoud.com (website lib/posthog.ts), so SkinScan shows up beside
 * the clinic site.
 *
 * Loaded only after the visitor accepts analytics in the cookie banner, only
 * on the live site, and only when NEXT_PUBLIC_POSTHOG_KEY is set. The script
 * is imported on demand, so visitors who never consent never download it.
 *
 * Privacy (docs/PRIVACY.md): no click autocapture (it would record text on
 * the results page), no session recording or heatmaps (they would capture
 * the photo and the scores). Events carry reason codes and counts only —
 * never the photo, scores, explanations, barcodes, names, emails or anything
 * medical. Add events only through this module. Hosts must stay in step with
 * the CSP in next.config.ts.
 *
 * Every event below except $pageview/$pageleave/$exception also goes to
 * Google Analytics (lib/google-analytics.ts) under the same name.
 *
 * Events:
 *   $pageview / $pageleave   automatic
 *   scan_started             { photos: 1 for an upload or the simple camera, up to 3 for the face scan }
 *   scan_completed           { withheld: how many of the six results were withheld, seconds }
 *   retake_requested         { reasons: quality issue codes, comma-separated, e.g. 'too_dark' }
 *   scan_failed              { reason: error code, e.g. 'timeout', 'network_error' }
 *   blocked                  { reason: 'signed_out', where: 'scan' }
 *   report_downloaded        {}
 *   booking_clicked          { where: 'results' }
 *   product_checked          { result: 'found' | 'not_found' | 'invalid' | 'error', via: 'barcode' | 'list' }
 *   product_searched         { results: number of matches } (never the typed name)
 *   $exception               uncaught errors (stack only)
 */

export const POSTHOG_KEY = process.env.NEXT_PUBLIC_POSTHOG_KEY || '';
export const POSTHOG_HOST = process.env.NEXT_PUBLIC_POSTHOG_HOST || 'https://eu.i.posthog.com';

type Props = Record<string, string | number | boolean | null | undefined>;

// One shared state per page on window: the layout's consent component and a
// page may each get their own copy of this module, and the page's events
// must still reach the one client the consent code started.
interface State {
  client: PostHog | null;
  loading: Promise<void> | null;
  consented: boolean;
  /** Events sent before the script finished loading (kept only after consent). */
  queue: [string, Props | undefined][];
}

function state(): State {
  const holder = globalThis as unknown as { __skinScanPostHog?: State };
  holder.__skinScanPostHog ??= { client: null, loading: null, consented: false, queue: [] };
  return holder.__skinScanPostHog;
}

// Errors thrown by scripts that in-app browsers (Facebook, Instagram on
// Android) inject into every page while it closes — not ours.
const IN_APP_BROWSER_NOISE = [/Java object is gone/i, /Java bridge method invocation error/i];

function isInAppBrowserNoise(event: { event: string; properties?: Record<string, unknown> }): boolean {
  if (event.event !== '$exception') return false;
  const list = event.properties?.$exception_list;
  const messages = Array.isArray(list)
    ? list.map((e) => `${(e as { value?: unknown })?.value ?? ''}`)
    : [`${event.properties?.$exception_message ?? ''}`];
  return messages.some((m) => IN_APP_BROWSER_NOISE.some((re) => re.test(m)));
}

export function startPostHog(): void {
  if (!POSTHOG_KEY || !isLiveSite()) return;
  const s = state();
  s.consented = true;
  if (s.client) {
    s.client.opt_in_capturing();
    return;
  }
  if (s.loading) return;
  s.loading = import('posthog-js')
    .then(({ default: posthog }) => {
      posthog.init(POSTHOG_KEY, {
        api_host: POSTHOG_HOST,
        person_profiles: 'identified_only',
        capture_pageview: 'history_change',
        capture_pageleave: true,
        autocapture: false,
        rageclick: false,
        capture_dead_clicks: false,
        capture_heatmaps: false,
        disable_session_recording: true,
        disable_surveys: true,
        disable_product_tours: true,
        disable_conversations: true,
        capture_exceptions: true,
        before_send: (event) => (event && isInAppBrowserNoise(event) ? null : event),
      });
      s.client = posthog;
      if (!s.consented) {
        posthog.opt_out_capturing();
        s.queue.length = 0;
        return;
      }
      for (const [event, props] of s.queue.splice(0)) posthog.capture(event, props);
    })
    .catch(() => {
      // Blocked by an extension or offline: analytics simply stays off.
      s.loading = null;
    });
}

/** The visitor chose "Essential only": stop and forget them. */
export function stopPostHog(): void {
  const s = state();
  s.consented = false;
  s.queue.length = 0;
  if (s.client) {
    s.client.opt_out_capturing();
    s.client.reset();
  }
}

export function trackEvent(event: string, props?: Props): void {
  const clean = props
    ? (Object.fromEntries(Object.entries(props).filter(([, v]) => v !== undefined)) as Record<string, string | number | boolean | null>)
    : undefined;
  // Google Analytics gets the same event when the visitor accepted analytics (it checks that itself).
  gaEvent(event, clean);
  const s = state();
  // A page's event can come before the layout's consent effect has started
  // PostHog; if the visitor already said yes, start it here.
  if (!s.consented) {
    if (readAnalyticsConsent() !== 'granted') return;
    startPostHog();
    if (!s.consented) return;
  }
  try {
    if (s.client) s.client.capture(event, clean);
    else if (s.queue.length < 50) s.queue.push([event, clean]);
  } catch {
    // Analytics must never break the page.
  }
}
