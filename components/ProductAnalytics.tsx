'use client';

import { useEffect } from 'react';
import { Analytics } from '@vercel/analytics/next';
import { CONSENT_EVENT, readAnalyticsConsent } from '@/lib/cookie-consent';
import { startPostHog, stopPostHog } from '@/lib/posthog';
import { pageViewWithoutQuery } from '@/lib/vercel-analytics';

/**
 * Site analytics.
 *
 * - Vercel Web Analytics: always on. It sets no cookies and counts anonymous
 *   page views on our own domain (paths only, see pageViewWithoutQuery).
 * - PostHog: started once the visitor has accepted analytics in the cookie
 *   banner (now or on an earlier visit), stopped if they change their mind.
 */
export default function ProductAnalytics() {
  useEffect(() => {
    function apply() {
      const consent = readAnalyticsConsent();
      if (consent === 'granted') startPostHog();
      else if (consent === 'denied') stopPostHog();
    }
    apply();
    window.addEventListener(CONSENT_EVENT, apply);
    return () => window.removeEventListener(CONSENT_EVENT, apply);
  }, []);
  return <Analytics beforeSend={pageViewWithoutQuery} />;
}
