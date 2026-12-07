'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../LocaleProvider';

/** Client helpers for the Hair Analysis pages: API calls, bilingual text, polling. */

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

type Init = { method?: string; body?: unknown; form?: FormData; signal?: AbortSignal };

export async function api<T = Record<string, unknown>>(path: string, init: Init = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/hair${path}`, {
      method: init.method ?? (init.body !== undefined || init.form ? 'POST' : 'GET'),
      headers: init.form ? undefined : init.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: init.form ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined),
      credentials: 'same-origin',
      cache: 'no-store',
      signal: init.signal,
    });
  } catch (error) {
    if ((error as Error).name === 'AbortError') throw error;
    throw new ApiError(0, 'network', 'No connection. Check the network and try again.');
  }
  const data = (await response.json().catch(() => ({}))) as { error?: { code: string; message: string } };
  if (!response.ok) throw new ApiError(response.status, data.error?.code ?? 'error', data.error?.message ?? 'Something went wrong.');
  return data as T;
}

/** Upload with progress (fetch has none for request bodies). */
export function upload<T>(path: string, form: FormData, onProgress: (fraction: number) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/hair${path}`);
    xhr.withCredentials = true;
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onerror = () => reject(new ApiError(0, 'network', 'The upload stopped. Check the connection and try again.'));
    xhr.onload = () => {
      let data: { error?: { code: string; message: string } } = {};
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        /* empty */
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data as T);
      else reject(new ApiError(xhr.status, data.error?.code ?? 'error', data.error?.message ?? 'Upload failed.'));
    };
    xhr.send(form);
  });
}

export function useTr() {
  const { locale, href } = useI18n();
  const ar = locale === 'ar';
  const tr = useCallback((en: string, arabic: string) => (ar ? arabic : en), [ar]);
  const pick = useCallback((text: { en: string; ar: string } | null | undefined) => (text ? (ar ? text.ar || text.en : text.en) : ''), [ar]);
  return { tr, pick, locale, ar, href };
}

export interface Me {
  configured: boolean;
  kind: 'staff' | 'patient' | 'anonymous';
  role?: 'doctor' | 'admin';
  name?: string;
  email?: string;
  unavailable?: boolean;
}

export function useHairMe() {
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    api<Me>('/me')
      .then((m) => live && (setMe(m), setError(null)))
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [attempt]);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  return { me, error, reload };
}

/** Loads data from the API, with reload; keeps the last data while reloading. */
export function useApi<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [settled, setSettled] = useState<string | null>(null);
  const [reloading, setReloading] = useState(false);
  const seq = useRef(0);
  // Only callbacks set state here, so a fetch never renders twice in a row.
  const fetchInto = useCallback(
    (n: number) =>
      path
        ? api<T>(path).then(
            (result) => {
              if (n !== seq.current) return;
              setData(result);
              setError(null);
            },
            (e: ApiError) => {
              if (n === seq.current) setError(e);
            },
          ).finally(() => {
            if (n !== seq.current) return;
            setSettled(path);
            setReloading(false);
          })
        : Promise.resolve(),
    [path],
  );
  useEffect(() => {
    void fetchInto(++seq.current);
  }, [fetchInto]);
  const reload = useCallback(() => {
    setReloading(true);
    return fetchInto(++seq.current);
  }, [fetchInto]);
  const loading = Boolean(path) && (settled !== path || reloading);
  return { data, error, loading, reload, setData };
}

/** Calls `fn` every `ms` while `active` (and the tab is visible). */
export function usePoll(fn: () => void, ms: number, active: boolean) {
  const saved = useRef(fn);
  useEffect(() => {
    saved.current = fn;
  });
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') saved.current();
    }, ms);
    return () => window.clearInterval(id);
  }, [ms, active]);
}

export function mediaUrl(imageId: string, variant: 'thumb' | 'processed' | 'source' = 'processed') {
  return `/api/hair/media/${imageId}/${variant}`;
}

export function fmtDate(value: string | Date | null | undefined, locale: string) {
  if (!value) return '';
  const d = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00Z`) : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Cairo' }).format(d);
}

/** Today in Cairo (the clinic's day), YYYY-MM-DD. */
export function cairoTodayClient(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
