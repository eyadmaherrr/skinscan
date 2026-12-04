import type { BeforeSendEvent } from '@vercel/analytics/next';

/**
 * Vercel Web Analytics keeps only the page path: query strings and fragments
 * are dropped before anything is sent, so a link's parameters (return
 * addresses after sign-in, search terms) never reach the analytics.
 */
export function pageViewWithoutQuery(event: BeforeSendEvent): BeforeSendEvent | null {
  try {
    const url = new URL(event.url);
    return { ...event, url: `${url.origin}${url.pathname}` };
  } catch {
    return null;
  }
}
