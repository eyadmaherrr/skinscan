'use client';

import { AlertTriangle, Camera, ClipboardList, LayoutDashboard, Loader2, LogIn, ShieldCheck, UserPlus } from 'lucide-react';
import type { ReactNode } from 'react';
import BrandHeader from '../BrandHeader';
import { useAuth } from '@/lib/client/use-auth';
import { REGION_KEYS, REGIONS, regionName, type RegionKey } from '@/lib/hair/regions';
import { STATUS_LABELS, type AssessmentStatus } from '@/lib/hair/status';
import { useHairMe, useTr, type Me } from './client';
import '@/app/hair.css';

/** Page frame for every Hair Analysis page. */
export function HairFrame({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <>
      <BrandHeader scanActive={false} />
      <main className={`hair-page${wide ? ' hair-wide' : ''}`} id="main">
        {children}
      </main>
    </>
  );
}

/**
 * Doctor/admin pages: checks access on the server (/api/hair/me) before
 * rendering. The API checks again on every request; this only decides what
 * to show.
 */
export function StaffGate({ children, admin = false, wide = false }: { children: (me: Me) => ReactNode; admin?: boolean; wide?: boolean }) {
  const { me, error, reload } = useHairMe();
  const { tr, href } = useTr();
  const { openSignIn } = useAuth();

  let body: ReactNode;
  if (error) body = <ErrorState message={error} onRetry={reload} />;
  else if (!me) body = <Loading />;
  else if (!me.configured)
    body = <Notice title={tr('Hair Analysis is not set up on this server', 'تحليل الشعر غير مُعد على هذا الخادم')}>{tr('The database connection is missing. See docs/HAIR_ANALYSIS.md.', 'اتصال قاعدة البيانات غير موجود.')}</Notice>;
  else if (me.kind === 'anonymous')
    body = me.unavailable ? (
      <ErrorState message={tr('The clinic sign-in service is not answering. Try again in a minute.', 'خدمة تسجيل الدخول لا تستجيب. حاول بعد دقيقة.')} onRetry={reload} />
    ) : (
      <Notice title={tr('Sign in with your clinic account', 'سجّل الدخول بحساب العيادة')}>
        <p>{tr('Hair Analysis is for Dr. Maher Clinics doctors (@drmahermahmoud.com).', 'تحليل الشعر لأطباء عيادات د. ماهر (@drmahermahmoud.com).')}</p>
        <button type="button" className="btn btn-primary" onClick={() => openSignIn()}>
          <LogIn size={16} aria-hidden /> {tr('Sign in', 'تسجيل الدخول')}
        </button>
      </Notice>
    );
  else if (me.kind !== 'staff' || (admin && me.role !== 'admin'))
    body = (
      <Notice title={tr('No access', 'لا يوجد صلاحية')}>
        <p>
          {admin
            ? tr('This page is for Hair Analysis admins.', 'هذه الصفحة لمشرفي تحليل الشعر.')
            : tr('Hair Analysis is for clinic doctors with a verified @drmahermahmoud.com email.', 'تحليل الشعر لأطباء العيادة ذوي بريد @drmahermahmoud.com موثّق.')}
        </p>
        {me.kind === 'patient' && (
          <a className="btn btn-ghost" href={href('/hair/progress')}>
            {tr('Open my hair progress', 'عرض متابعة شعري')}
          </a>
        )}
      </Notice>
    );
  else
    body = (
      <>
        <nav className="hair-subnav" aria-label={tr('Hair Analysis', 'تحليل الشعر')}>
          <a href={href('/hair')}>
            <LayoutDashboard size={16} aria-hidden /> {tr('Dashboard', 'لوحة المتابعة')}
          </a>
          <a href={href('/hair/new-report')}>
            <Camera size={16} aria-hidden /> {tr('New report', 'تقرير جديد')}
          </a>
          <a href={href('/hair/patients/new')}>
            <UserPlus size={16} aria-hidden /> {tr('New patient', 'مريض جديد')}
          </a>
          {me.role === 'admin' && (
            <a href={href('/hair/admin')}>
              <ShieldCheck size={16} aria-hidden /> {tr('Access & audit', 'الصلاحيات والسجل')}
            </a>
          )}
          <span className="hair-subnav-who">
            <ClipboardList size={14} aria-hidden /> {me.name || me.email} · {me.role === 'admin' ? tr('Admin', 'مشرف') : tr('Doctor', 'طبيب')}
          </span>
        </nav>
        {children(me)}
      </>
    );

  return <HairFrame wide={wide}>{body}</HairFrame>;
}

export function Loading({ label }: { label?: string }) {
  const { tr } = useTr();
  return (
    <div className="hair-state" role="status" aria-live="polite">
      <Loader2 className="hair-spin" size={22} aria-hidden /> {label ?? tr('Loading…', 'جارٍ التحميل…')}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { tr } = useTr();
  return (
    <div className="hair-state hair-error" role="alert">
      <AlertTriangle size={20} aria-hidden /> <span>{message}</span>
      {onRetry && (
        <button type="button" className="btn btn-ghost" onClick={onRetry}>
          {tr('Try again', 'حاول مرة أخرى')}
        </button>
      )}
    </div>
  );
}

export function Notice({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <section className="hair-card hair-notice glass">
      <h1>{title}</h1>
      {children}
    </section>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="hair-empty">{children}</p>;
}

export function StatusBadge({ status }: { status: string }) {
  const { pick } = useTr();
  return <span className={`hair-badge s-${status}`}>{pick(STATUS_LABELS[status as AssessmentStatus]) || status}</span>;
}

export function InlineError({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <p className="hair-inline-error" role="alert">
      <AlertTriangle size={15} aria-hidden /> {error}
    </p>
  );
}

/** Top view of the scalp with the 8 regions; the chosen one is highlighted. Click to choose. */
export function ScalpMap({
  value,
  onChange,
  counts,
  size = 220,
}: {
  value: string | null;
  onChange?: (region: RegionKey) => void;
  counts?: Partial<Record<string, number>>;
  size?: number;
}) {
  const { pick, tr } = useTr();
  // Region shapes on a 200×240 head seen from above (front at the top).
  const shapes: Record<RegionKey, { d: string; lx: number; ly: number }> = {
    frontal_hairline: { d: 'M60 40 Q100 18 140 40 L132 56 Q100 40 68 56 Z', lx: 100, ly: 40 },
    frontal: { d: 'M68 56 Q100 40 132 56 L138 92 L62 92 Z', lx: 100, ly: 74 },
    mid_scalp: { d: 'M62 92 L138 92 L140 128 L60 128 Z', lx: 100, ly: 110 },
    vertex: { d: 'M60 128 L140 128 L138 158 L62 158 Z', lx: 100, ly: 143 },
    crown: { d: 'M62 158 L138 158 Q136 186 100 192 Q64 186 62 158 Z', lx: 100, ly: 174 },
    temporal_left: { d: 'M60 40 L68 56 L62 92 L60 128 L40 120 Q30 80 44 50 Z', lx: 48, ly: 88 },
    temporal_right: { d: 'M140 40 L132 56 L138 92 L140 128 L160 120 Q170 80 156 50 Z', lx: 152, ly: 88 },
    occipital: { d: 'M40 120 L60 128 L62 158 Q64 186 100 192 Q136 186 138 158 L140 128 L160 120 Q166 190 100 226 Q34 190 40 120 Z', lx: 100, ly: 212 },
  };
  return (
    <svg className="hair-scalpmap" viewBox="0 0 200 240" width={size} height={(size * 240) / 200} role="group" aria-label={tr('Scalp map', 'خريطة فروة الرأس')}>
      <ellipse cx="100" cy="122" rx="76" ry="110" className="head" />
      <path d="M92 6 L100 -2 L108 6" className="nose" />
      {REGION_KEYS.map((key) => {
        const s = shapes[key];
        const n = counts?.[key];
        return (
          <g
            key={key}
            className={`region${value === key ? ' on' : ''}${onChange ? ' clickable' : ''}`}
            onClick={onChange ? () => onChange(key) : undefined}
            onKeyDown={onChange ? (e) => (e.key === 'Enter' || e.key === ' ') && onChange(key) : undefined}
            tabIndex={onChange ? 0 : undefined}
            role={onChange ? 'button' : undefined}
            aria-pressed={onChange ? value === key : undefined}
            aria-label={pick(REGIONS[key].name)}
          >
            <title>{pick(REGIONS[key].name)}</title>
            <path d={s.d} />
            {n ? (
              <text x={s.lx} y={s.ly + 4} textAnchor="middle">
                {n}
              </text>
            ) : null}
          </g>
        );
      })}
      <text x="100" y="12" textAnchor="middle" className="front">
        {tr('FRONT', 'الأمام')}
      </text>
    </svg>
  );
}

export function RegionSelect({
  value,
  custom,
  onChange,
  id,
}: {
  value: string;
  custom: string;
  onChange: (region: string, custom: string) => void;
  id?: string;
}) {
  const { pick, tr, locale } = useTr();
  return (
    <div className="hair-row">
      <select id={id} value={value} onChange={(e) => onChange(e.target.value, custom)} aria-label={tr('Scalp region', 'منطقة فروة الرأس')}>
        <option value="">{tr('Choose region…', 'اختر المنطقة…')}</option>
        {REGION_KEYS.map((k) => (
          <option key={k} value={k}>
            {pick(REGIONS[k].name)}
          </option>
        ))}
        <option value="custom">{tr('Custom region…', 'منطقة مخصصة…')}</option>
      </select>
      {value === 'custom' && (
        <input value={custom} maxLength={60} onChange={(e) => onChange('custom', e.target.value)} placeholder={tr('Region name', 'اسم المنطقة')} aria-label={tr('Custom region name', 'اسم المنطقة المخصصة')} />
      )}
      {value && value !== 'custom' && <span className="dim hair-small">{regionName(value, null, locale)}</span>}
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="hair-field">
      <span>{label}</span>
      {children}
      {hint && <small className="dim">{hint}</small>}
    </label>
  );
}
