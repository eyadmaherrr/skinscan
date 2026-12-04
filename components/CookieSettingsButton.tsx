'use client';

import { openCookieSettings } from '@/lib/cookie-consent';

/** Reopens the cookie banner so the visitor can change their analytics choice. */
export default function CookieSettingsButton({ label }: { label: string }) {
  return (
    <button type="button" className="btn btn-sm" onClick={openCookieSettings}>
      {label}
    </button>
  );
}
