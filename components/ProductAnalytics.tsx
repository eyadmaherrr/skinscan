'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { Analytics } from '@vercel/analytics/next';
import { CONSENT_EVENT, readAnalyticsConsent } from '@/lib/cookie-consent';
import { disableGoogleAnalytics, gaPageView, loadGoogleAnalytics } from '@/lib/google-analytics';
import { startPostHog, stopPostHog } from '@/lib/posthog';
import { pageViewWithoutQuery } from '@/lib/vercel-analytics';

/**
 * Site analytics.
 *
 * - Vercel Web Analytics: always on. It sets no cookies and counts anonymous
 *   page views on our own domain (paths only, see pageViewWithoutQuery).
 * - PostHog and Google Analytics 4: started once the visitor has accepted
 *   analytics in the cookie banner (now or on an earlier visit), stopped if
 *   they change their mind. GA page views are sent here on each route change,
 *   path only.
 */
export default function ProductAnalytics() {
  useEffect(() => {
    function apply() {
      const consent = readAnalyticsConsent();
      if (consent === 'granted') {
        startPostHog();
        loadGoogleAnalytics();
      } else if (consent === 'denied') {
        stopPostHog();
        disableGoogleAnalytics();
      }
    }
    apply();
    window.addEventListener(CONSENT_EVENT, apply);
    return () => window.removeEventListener(CONSENT_EVENT, apply);
  }, []);
  const pathname = usePathname();
  useEffect(() => gaPageView(), [pathname]);
  return <Analytics beforeSend={pageViewWithoutQuery} />;
}
