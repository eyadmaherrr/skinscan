'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useI18n } from './LocaleProvider';
import { COOKIE_SETTINGS_EVENT, readAnalyticsConsent, saveAnalyticsConsent, type AnalyticsConsent } from '@/lib/cookie-consent';

/**
 * Asks once whether product analytics may run ("Accept all") or only the
 * essential sign-in cookie ("Essential only"), like drmahermahmoud.com's
 * banner. Reopened from "Cookie settings" on the privacy page. Browsers that
 * block site data cannot remember the choice, so it shows on each visit there.
 */
export default function CookieBanner() {
  const { t, href } = useI18n();
  const [show, setShow] = useState(false);

  useEffect(() => {
    const reopen = () => setShow(true);
    window.addEventListener(COOKIE_SETTINGS_EVENT, reopen);
    const timer = readAnalyticsConsent() ? undefined : setTimeout(() => setShow(true), 700);
    return () => {
      window.removeEventListener(COOKIE_SETTINGS_EVENT, reopen);
      if (timer) clearTimeout(timer);
    };
  }, []);

  function choose(consent: AnalyticsConsent) {
    saveAnalyticsConsent(consent);
    setShow(false);
  }

  if (!show) return null;

  return (
    <div className="cookie-banner" role="region" aria-label={t.cookies.label}>
      <div className="cookie-content">
        <div className="cookie-text">
          <h3>{t.cookies.title}</h3>
          <p>{t.cookies.text}</p>
        </div>
        <div className="cookie-actions">
          <Link href={href('/privacy')} className="link-btn">
            {t.legal.privacy}
          </Link>
          <button type="button" className="btn btn-sm" onClick={() => choose('denied')}>
            {t.cookies.essentialOnly}
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => choose('granted')}>
            {t.cookies.accept}
          </button>
        </div>
      </div>
    </div>
  );
}
