import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { readAnalyticsConsent, saveAnalyticsConsent } from '../lib/cookie-consent';
import { trackEvent } from '../lib/posthog';
import { pageViewWithoutQuery } from '../lib/vercel-analytics';

type Holder = { window?: unknown; localStorage?: unknown; __skinScanPostHog?: { queue: unknown[]; consented: boolean } };
const g = globalThis as unknown as Holder;

/** A browser-like window and local storage for the consent module. */
function fakeBrowser(hostname: string) {
  const store = new Map<string, string>();
  const events: string[] = [];
  g.localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
  g.window = { location: { hostname }, dispatchEvent: (e: Event) => events.push(e.type) };
  return { store, events };
}

afterEach(() => {
  delete g.window;
  delete g.localStorage;
  delete g.__skinScanPostHog;
});

describe('analytics privacy', () => {
  it('sends page paths to Vercel Analytics without query strings or fragments', () => {
    const out = pageViewWithoutQuery({ type: 'pageview', url: 'https://skinscan.drmahermahmoud.com/products?q=retinol#top' });
    assert.equal(out?.url, 'https://skinscan.drmahermahmoud.com/products');
  });

  it('records nothing in PostHog before the visitor accepts analytics', () => {
    fakeBrowser('skinscan.drmahermahmoud.com');
    assert.equal(readAnalyticsConsent(), null);
    trackEvent('scan_started');
    assert.equal(g.__skinScanPostHog?.consented, false);
    assert.equal(g.__skinScanPostHog?.queue.length, 0);
  });

  it('remembers the choice and announces it, and stays off outside a production build on the live site', () => {
    const { events } = fakeBrowser('skinscan.drmahermahmoud.com');
    saveAnalyticsConsent('granted');
    assert.equal(readAnalyticsConsent(), 'granted');
    assert.deepEqual(events, ['skinscan_consent_change']);
    // Tests do not run a production build, so PostHog must not start or queue anything.
    trackEvent('scan_started');
    assert.equal(g.__skinScanPostHog?.consented, false);
    assert.equal(g.__skinScanPostHog?.queue.length, 0);
    saveAnalyticsConsent('denied');
    assert.equal(readAnalyticsConsent(), 'denied');
  });
});
