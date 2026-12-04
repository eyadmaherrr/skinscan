'use client';

import {
  ArrowUpRight,
  BookOpen,
  CalendarDays,
  Camera,
  CircleDot,
  ClipboardList,
  Clock3,
  Eye,
  Gauge,
  Lock,
  Palette,
  ScanBarcode,
  ScanFace,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Sun,
  Waves,
} from 'lucide-react';
import FaceScanIllustration from './FaceScanIllustration';
import { useI18n } from './LocaleProvider';
import { bookingLink } from '@/lib/client/use-auth';

/** The six measures, in the order of lib/messages.ts landing.measures.items. */
const MEASURES = [
  { slug: 'acne', icon: CircleDot },
  { slug: 'pigmentation', icon: Palette },
  { slug: 'redness', icon: Sparkles },
  { slug: 'skin-shine', icon: Sun },
  { slug: 'skin-texture', icon: Waves },
  { slug: 'under-eye-darkness', icon: Eye },
] as const;

const STEP_ICONS = [Camera, ClipboardList, Stethoscope] as const;

/**
 * The home screen, laid out like drmahermahmoud.com's home page: hero with
 * the scan illustration in a ring, a quick-action bar, a strip of facts,
 * then numbered sections (how it works, what it measures) and a closing
 * privacy card. "Start skin scan" in the hero is the screen's one primary
 * action (docs/UX_RULES.md G1); every other action is a ghost button or a
 * card.
 */
export default function Landing({ onStart, signInNeeded }: { onStart: () => void; signInNeeded: boolean }) {
  const { t, href, locale } = useI18n();
  const l = t.landing;
  const booking = bookingLink(locale);

  return (
    <div className="home">
      {/* ================= HERO ================= */}
      <section className="home-hero" aria-labelledby="hero-title">
        <div className="hero-copy">
          <span className="eyebrow">
            <span className="live-dot" aria-hidden />
            {l.eyebrow}
          </span>

          <h1 id="hero-title">
            <span className="srOnly">{l.name} — </span>
            {l.title}
            <br />
            <em>{l.titleAccent}</em>
          </h1>

          <p className="lede">{l.lead}</p>

          <div className="hero-buttons">
            <button type="button" className="btn btn-primary" onClick={onStart}>
              <ScanFace aria-hidden /> {l.start}
            </button>
            <a href={href('/products')} className="btn btn-ghost">
              <ScanBarcode aria-hidden /> {l.checkProduct}
            </a>
          </div>

          <p className="hero-fine">{l.finePrint}</p>

          <ul className="trust" aria-label={l.about}>
            <li>
              <ShieldCheck aria-hidden />
              <span>
                <b>{l.trust.privateTitle}</b>
                <small>{l.trust.privateText}</small>
              </span>
            </li>
            <li>
              <Gauge aria-hidden />
              <span>
                <b>{l.trust.measuresTitle}</b>
                <small>{l.trust.measuresText}</small>
              </span>
            </li>
            <li>
              <Clock3 aria-hidden />
              <span>
                <b>{l.trust.minuteTitle}</b>
                <small>{signInNeeded ? l.trust.signInToStart : l.trust.noAccount}</small>
              </span>
            </li>
          </ul>
        </div>

        <div className="hero-art" aria-hidden>
          <div className="scan-ring">
            <div className="scan-disc">
              <FaceScanIllustration />
            </div>
          </div>
          <div className="art-tag art-tag-top">
            <ScanFace size={16} />
            {l.tagTop}
          </div>
          <div className="art-tag art-tag-bottom">
            <Lock size={16} />
            {l.tagBottom}
          </div>
        </div>

        <nav className="quickbar glass" aria-label={l.quickLabel}>
          <button type="button" onClick={onStart}>
            <span className="qk-icon">
              <Camera aria-hidden />
            </span>
            <span>
              <b>{l.quick.scanTitle}</b>
              <small>{l.quick.scanText}</small>
            </span>
            <ArrowUpRight className="qk-arrow" aria-hidden />
          </button>
          <a href={href('/products')}>
            <span className="qk-icon">
              <ScanBarcode aria-hidden />
            </span>
            <span>
              <b>{l.quick.productsTitle}</b>
              <small>{l.quick.productsText}</small>
            </span>
            <ArrowUpRight className="qk-arrow" aria-hidden />
          </a>
          <a href={href('/skin-analysis')}>
            <span className="qk-icon">
              <BookOpen aria-hidden />
            </span>
            <span>
              <b>{l.quick.topicsTitle}</b>
              <small>{l.quick.topicsText}</small>
            </span>
            <ArrowUpRight className="qk-arrow" aria-hidden />
          </a>
          <a href={booking}>
            <span className="qk-icon">
              <CalendarDays aria-hidden />
            </span>
            <span>
              <b>{l.quick.bookTitle}</b>
              <small>{l.quick.bookText}</small>
            </span>
            <ArrowUpRight className="qk-arrow" aria-hidden />
          </a>
        </nav>
      </section>

      <section className="why-strip" aria-label={l.stripLabel}>
        {l.strip.map((item, index) => (
          <span key={item} className="why-item">
            {index > 0 ? <i aria-hidden>✳</i> : null}
            <span>{item}</span>
          </span>
        ))}
      </section>

      {/* ================= 01 / HOW IT WORKS ================= */}
      <section className="block" aria-labelledby="steps-title">
        <div className="section-heading">
          <div>
            <span className="eyebrow">01 / {l.steps.eyebrow}</span>
            <h2 id="steps-title">
              {l.steps.title} <em>{l.steps.titleAccent}</em>
            </h2>
          </div>
          <p>{l.steps.text}</p>
        </div>

        <ol className="svc-grid steps-grid">
          {l.steps.items.map((step, index) => {
            const Icon = STEP_ICONS[index];
            return (
              <li className="svc-card glass" key={step.title}>
                <header>
                  <span className="svc-icon">
                    <Icon aria-hidden />
                  </span>
                  <span className="svc-no" aria-hidden>
                    0{index + 1}
                  </span>
                </header>
                <h3>{step.title}</h3>
                <p className="svc-text">{step.text}</p>
              </li>
            );
          })}
        </ol>
      </section>

      {/* ================= 02 / WHAT IT MEASURES ================= */}
      <section className="block" aria-labelledby="measures-title">
        <div className="section-heading">
          <div>
            <span className="eyebrow">02 / {l.measures.eyebrow}</span>
            <h2 id="measures-title">
              {l.measures.title} <em>{l.measures.titleAccent}</em>
            </h2>
          </div>
          <p>{l.measures.text}</p>
        </div>

        <ul className="svc-grid measure-grid">
          {l.measures.items.map((item, index) => {
            const { slug, icon: Icon } = MEASURES[index];
            return (
              <li key={slug}>
                <a className="svc-card measure-card glass" href={href(`/skin-analysis/${slug}`)}>
                  <header>
                    <span className="svc-icon">
                      <Icon aria-hidden />
                    </span>
                    <span className="svc-no" aria-hidden>
                      0{index + 1}
                    </span>
                  </header>
                  <h3>{item.title}</h3>
                  <p className="svc-text">{item.text}</p>
                  <span className="text-link">
                    {l.measures.more} <ArrowUpRight size={16} className="flip-rtl" aria-hidden />
                  </span>
                </a>
              </li>
            );
          })}
        </ul>
      </section>

      {/* ================= CLOSING ================= */}
      <section className="block" aria-labelledby="closing-title">
        <div className="closing-card glass">
          <span className="svc-icon closing-icon">
            <Lock aria-hidden />
          </span>
          <div className="closing-copy">
            <span className="eyebrow">{l.closing.eyebrow}</span>
            <h2 id="closing-title">
              {l.closing.title} <em>{l.closing.titleAccent}</em>
            </h2>
            <p>{l.closing.text}</p>
          </div>
          <div className="closing-actions">
            <a href={href('/privacy')} className="btn btn-ghost">
              <ShieldCheck aria-hidden /> {t.legal.privacy}
            </a>
            <a href={booking} className="btn btn-ghost">
              <CalendarDays aria-hidden /> {l.closing.book}
            </a>
          </div>
        </div>
      </section>
    </div>
  );
}
