import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

// Runs in its own process (node --test): pretend to be the live production build
// before the module reads its settings.
process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID = 'G-TEST123';
(process.env as Record<string, string>).NODE_ENV = 'production';

type Entry = IArguments | unknown[];
const store = new Map<string, string>();
const scripts: string[] = [];
const cookieWrites: string[] = [];
const location = { hostname: 'skinscan.drmahermahmoud.com', origin: 'https://skinscan.drmahermahmoud.com', pathname: '/en/products' };
const win: Record<string, unknown> = { location, dispatchEvent: () => true };
const g = globalThis as unknown as Record<string, unknown>;
g.window = win;
g.localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};
g.document = {
  title: 'Product check',
  referrer: 'https://www.google.com/search?q=retinol+serum',
  get cookie() {
    return '_ga=GA1.1.1; _ga_TEST123=GS1; patient_session=x';
  },
  set cookie(v: string) {
    cookieWrites.push(v);
  },
  head: { appendChild: (el: { src: string }) => void scripts.push(el.src) },
  createElement: () => ({}),
};
// gtag pushes onto window.dataLayer; the module uses the window object we gave it.
const calls = () =>
  ((win.dataLayer as Entry[]) ?? [])
    .filter((a) => Object.prototype.toString.call(a) !== '[object Object]')
    .map((a) => Array.from(a as ArrayLike<unknown>));

describe('Google Analytics privacy', async () => {
  const ga = await import('../lib/google-analytics');
  const { trackEvent } = await import('../lib/posthog');
  const { saveAnalyticsConsent } = await import('../lib/cookie-consent');

  it('sends nothing before the visitor accepts analytics', () => {
    trackEvent('scan_started');
    ga.gaPageView();
    assert.equal(win.dataLayer, undefined);
    assert.equal(scripts.length, 0);
  });

  it('after consent: path-only addresses on every hit, no Google Signals or ad personalisation, cookies on this subdomain', () => {
    location.pathname = '/en/products';
    (win as { location: unknown }).location = { ...location, href: 'https://skinscan.drmahermahmoud.com/en/products?q=retinol#x' };
    saveAnalyticsConsent('granted');
    ga.loadGoogleAnalytics();
    assert.match(scripts[0], /^https:\/\/www\.googletagmanager\.com\/gtag\/js\?id=G-TEST123$/);
    // Every hit (including any gtag.js sends by itself) gets the clean address and the privacy flags.
    const set = calls().find((c) => c[0] === 'set');
    assert.deepEqual(set?.[1], {
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
      cookie_domain: 'skinscan.drmahermahmoud.com',
      page_location: 'https://skinscan.drmahermahmoud.com/en/products',
      page_referrer: 'https://www.google.com/search',
    });
    const config = calls().find((c) => c[0] === 'config');
    assert.deepEqual(config?.[2], {
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
      cookie_domain: 'skinscan.drmahermahmoud.com',
    });
    // The container's GA tag starts only after the fields above are set.
    const pushes = (win.dataLayer as unknown[]).filter((e) => Object.prototype.toString.call(e) === '[object Object]');
    assert.deepEqual(pushes, [{ event: 'skinscan_ga_start' }]);
    const order = (win.dataLayer as unknown[]).findIndex((e) => (e as { event?: string })?.event === 'skinscan_ga_start');
    assert.ok(order > (win.dataLayer as unknown[]).findIndex((e) => Array.from(e as ArrayLike<unknown>)[0] === 'set'));
    // The tag sends the first page view itself: no second one from us.
    assert.equal(calls().filter((c) => c[1] === 'page_view').length, 0);
    // The same path again (a re-render) is not counted twice.
    ga.gaPageView();
    assert.equal(calls().filter((c) => c[1] === 'page_view').length, 0);
    // A client-side navigation: the referrer is the previous path, still without a query.
    (win as { location: typeof location }).location = { ...location, pathname: '/en/scan' };
    ga.gaPageView();
    const views = calls().filter((c) => c[1] === 'page_view');
    assert.equal(views.length, 1);
    assert.deepEqual(views[0][2], {
      page_location: 'https://skinscan.drmahermahmoud.com/en/scan',
      page_referrer: 'https://skinscan.drmahermahmoud.com/en/products',
      page_title: 'Product check',
    });
    // ...and later hits on that page use it too.
    assert.deepEqual(calls().filter((c) => c[0] === 'set').at(-1)?.[1], {
      page_location: 'https://skinscan.drmahermahmoud.com/en/scan',
      page_referrer: 'https://skinscan.drmahermahmoud.com/en/products',
    });
  });

  it('product events reach GA with their props; PostHog-only $ events do not', () => {
    trackEvent('product_searched', { results: 3 });
    trackEvent('$exception', { x: 1 });
    const events = calls().filter((c) => c[0] === 'event' && c[1] !== 'page_view');
    assert.deepEqual(events, [['event', 'product_searched', { results: 3 }]]);
  });

  it('"Essential only" stops GA and deletes only the _ga cookies', () => {
    saveAnalyticsConsent('denied');
    ga.disableGoogleAnalytics(); // ProductAnalytics does this on the consent event
    assert.equal(win['ga-disable-G-TEST123'], true);
    assert.ok(cookieWrites.length > 0);
    assert.ok(cookieWrites.every((c) => /^_ga(_TEST123)?=; Max-Age=0/.test(c)));
    assert.ok(!cookieWrites.some((c) => c.includes('domain=.drmahermahmoud.com')));
    const before = calls().length;
    trackEvent('scan_started');
    assert.equal(calls().length, before);
  });
});
