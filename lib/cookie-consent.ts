/**
 * Analytics consent, as on drmahermahmoud.com (website lib/analytics.ts).
 *
 * Essential: the clinic sign-in cookie, always. Analytics: PostHog product
 * analytics, only after the visitor chooses "Accept all" in the cookie
 * banner. The choice is remembered in this browser's local storage only
 * (it is not shared with drmahermahmoud.com, which is a different origin).
 *
 * Vercel Web Analytics needs no consent: it sets no cookies and counts
 * anonymous page views on our own domain.
 */

const CONSENT_KEY = 'skinscan_analytics_consent';

/** Older key, set when the one-button notice was acknowledged. Not a choice about analytics. */
const OLD_NOTICE_KEY = 'dma_cookie_notice';

/** Fired on window when the visitor makes or changes their choice. */
export const CONSENT_EVENT = 'skinscan_consent_change';

/** Fired on window to show the cookie banner again ("Cookie settings"). */
export const COOKIE_SETTINGS_EVENT = 'skinscan_cookie_settings';

export type AnalyticsConsent = 'granted' | 'denied';

export function readAnalyticsConsent(): AnalyticsConsent | null {
  try {
    const value = localStorage.getItem(CONSENT_KEY);
    return value === 'granted' || value === 'denied' ? value : null;
  } catch {
    return null;
  }
}

export function saveAnalyticsConsent(value: AnalyticsConsent): void {
  try {
    localStorage.setItem(CONSENT_KEY, value);
    localStorage.removeItem(OLD_NOTICE_KEY);
  } catch {
    // Storage blocked: the choice applies to this page view only.
  }
  window.dispatchEvent(new Event(CONSENT_EVENT));
}

/** Show the cookie banner again so the visitor can change their choice. */
export function openCookieSettings(): void {
  window.dispatchEvent(new Event(COOKIE_SETTINGS_EVENT));
}

/** Analytics run only in a production build served from a real host (never localhost). */
export function isLiveSite(): boolean {
  if (process.env.NODE_ENV !== 'production') return false;
  const host = window.location.hostname;
  return !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(host) && !host.endsWith('.localhost');
}
