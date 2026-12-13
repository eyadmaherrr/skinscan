'use client';

import { useState } from 'react';
import { Camera, ExternalLink, ScanSearch, Stethoscope } from 'lucide-react';
import { GLOSSARY, MAIN_KEYS, plainFinding, type PlainFinding } from '@/lib/hair/plain';
import { fmtDate, mediaUrl, useTr } from './client';
import ImageViewer, { FIT, type View } from './ImageViewer';
import RoshetaSheet, { type SheetData, type SheetSignature } from './RoshetaSheet';

type Bi = { en: string; ar: string };
export interface Snapshot {
  id?: string;
  title: string;
  publishedAt: string | null;
  doctorName: string;
  assessments: { id: string; date: string; treatmentMonth: number | null }[];
  summary: string | null;
  recommendations: string | null;
  followUp: { date: string | null; notes: string | null };
  snapshots: { imageId: string; region: string; regionName: Bi; capturedAt: string; assessmentDate: string; treatmentMonth: number | null; label: string | null; note: string | null }[];
  comparisons: { region: string; regionName: Bi; title: string | null; note: string | null; before: { imageId: string; date: string; treatmentMonth: number | null }; after: { imageId: string; date: string; treatmentMonth: number | null } }[];
  findings: { key?: string; imageId?: string | null; name: Bi; value: Bi; regionName: Bi | null; note: string | null }[];
  prescriptions: {
    date: string;
    doctorName: string;
    diagnosis: string | null;
    items: { name: string; dosage: string; frequency: string; duration: string; instructions: string }[];
    notes: string | null;
    roshetaUrl: string | null;
    /** The signed Rosheta sheet (reports published since 2026-12-13). */
    sheet?: (SheetData & { signature: SheetSignature | null }) | null;
  }[];
}

type Item = { plain: PlainFinding; note: string | null };
type Snap = Snapshot['snapshots'][number];

/** Results next to the photo they came from; older reports have no photo id, so their region is used when it names one photo. */
function groupByPhoto(report: Snapshot) {
  const groups = report.snapshots.map((snap) => ({ snap, items: [] as Item[] }));
  const other: Item[] = [];
  for (const f of report.findings) {
    const item = { plain: plainFinding(f), note: f.note };
    let group = f.imageId ? groups.find((g) => g.snap.imageId === f.imageId) : undefined;
    if (!group && !f.imageId && f.regionName) {
      const same = groups.filter((g) => g.snap.regionName.en === f.regionName!.en);
      if (same.length === 1) group = same[0];
    }
    (group ? group.items : other).push(item);
  }
  const order = (i: Item) => (i.plain.main ? MAIN_KEYS.indexOf(i.plain.key ?? '') : 100);
  for (const g of groups) g.items.sort((a, b) => order(a) - order(b));
  other.sort((a, b) => order(a) - order(b));
  return { groups, other };
}

/**
 * What the patient sees (the published copy), written so that someone with
 * no medical training can follow it: each result has a plain title, an
 * everyday value, what it is and how to read a change at the next visit
 * (lib/hair/plain.ts), next to the photo it came from. Used by the patient
 * dashboard, the tracking link page and the doctor's preview, so the preview
 * is exact.
 */
export default function PatientReport({ report }: { report: Snapshot }) {
  const { tr, pick, locale } = useTr();
  const [open, setOpen] = useState<string | null>(null);
  const month = (m: number | null) => (m === null ? '' : ` · ${tr('month', 'الشهر')} ${m}`);
  const { groups, other } = groupByPhoto(report);
  const hasResults = report.findings.length > 0;
  return (
    <article className="hair-report hair-card glass">
      <header>
        <h2 dir="auto">{report.title}</h2>
        <p className="dim hair-small">
          {report.doctorName}
          {report.publishedAt ? ` · ${tr('shared', 'نُشر')} ${fmtDate(report.publishedAt, locale)}` : ''}
        </p>
        {report.assessments.length > 0 && (
          <p className="dim hair-small">
            {tr('Visits', 'الزيارات')}: {report.assessments.map((a) => fmtDate(a.date, locale) + month(a.treatmentMonth)).join(' → ')}
          </p>
        )}
      </header>

      {report.summary && (
        <section className="hair-plain-note-card">
          <h3>{tr('A note from your doctor', 'رسالة من طبيبك')}</h3>
          <p dir="auto" style={{ whiteSpace: 'pre-wrap' }}>{report.summary}</p>
        </section>
      )}

      {(hasResults || report.snapshots.length > 0) && (
        <section className="hair-plain-how">
          <h3>{tr('How this report was made', 'كيف أُعدّ هذا التقرير')}</h3>
          <ol>
            <li>
              <Camera size={18} aria-hidden />
              <span>{tr('Close-up photos of your scalp were taken with a small camera-microscope.', 'التُقطت صور قريبة لفروة رأسك بكاميرا صغيرة مكبّرة.')}</span>
            </li>
            <li>
              <ScanSearch size={18} aria-hidden />
              <span>{tr('A computer measured what it could see in each photo: the hairs, their thickness and the skin.', 'قاس الكمبيوتر ما يظهر في كل صورة: الشعر وسُمكه والجلد.')}</span>
            </li>
            <li>
              <Stethoscope size={18} aria-hidden />
              <span>{tr('Your doctor checked every result before sending it to you.', 'راجع طبيبك كل نتيجة قبل إرسالها إليك.')}</span>
            </li>
          </ol>
          <p className="dim hair-small">
            {tr(
              'The numbers mean most when you compare them with your own photos of the same spot at later visits, taken the same way. They describe the photo; they are not a diagnosis.',
              'تفيد الأرقام أكثر عند مقارنتها بصورك أنت لنفس المكان في الزيارات القادمة، بنفس طريقة التصوير. هي وصف للصورة وليست تشخيصًا.',
            )}
          </p>
        </section>
      )}

      {report.comparisons.length > 0 && (
        <section>
          <h3>{tr('The same spot, then and now', 'نفس المكان، قبل والآن')}</h3>
          <p className="dim hair-small">{tr('Tap a photo to see it larger.', 'اضغط على الصورة لتكبيرها.')}</p>
          <div className="hair-grid two">
            {report.comparisons.map((c, i) => (
              <figure key={i} className="snap" style={{ margin: 0 }}>
                <div className="pair">
                  <ZoomThumb id={c.before.imageId} open={open} setOpen={setOpen} label={`${tr('Before', 'قبل')} · ${fmtDate(c.before.date, locale)}`} />
                  <ZoomThumb id={c.after.imageId} open={open} setOpen={setOpen} label={`${tr('Now', 'الآن')} · ${fmtDate(c.after.date, locale)}`} />
                </div>
                <figcaption>
                  <b dir="auto">{c.title || pick(c.regionName)}</b>
                  <div className="dim">
                    {tr('Before', 'قبل')}: {fmtDate(c.before.date, locale)}
                    {month(c.before.treatmentMonth)} → {tr('Now', 'الآن')}: {fmtDate(c.after.date, locale)}
                    {month(c.after.treatmentMonth)}
                  </div>
                  {c.note && <p dir="auto">{c.note}</p>}
                </figcaption>
              </figure>
            ))}
          </div>
        </section>
      )}

      {groups.length > 0 && (
        <section>
          <h3>{hasResults ? tr('What we saw, photo by photo', 'ما رأيناه، صورة بصورة') : tr('Scalp photos', 'صور فروة الرأس')}</h3>
          {groups.map((g, n) => (
            <PhotoResults key={g.snap.imageId} snap={g.snap} n={n + 1} items={g.items} open={open} setOpen={setOpen} />
          ))}
        </section>
      )}

      {other.length > 0 && (
        <section>
          <h3>{groups.length ? tr('Other results', 'نتائج أخرى') : tr('Results', 'النتائج')}</h3>
          <Results items={other} />
        </section>
      )}

      {report.prescriptions.length > 0 && (
        <section className="rx">
          <h3>{tr('Your prescription', 'روشتتك')}</h3>
          {report.prescriptions.map((p, i) =>
            p.sheet ? (
              <div key={i} className="hair-rx-report">
                <p className="dim hair-small">
                  {tr(
                    'Signed by Dr. Maher Mahmoud. Use your medicines as written here; ask the clinic if anything is unclear.',
                    'موقّعة من د. ماهر محمود. استخدم أدويتك كما هو مكتوب هنا، واسأل العيادة إذا لم يتضح شيء.',
                  )}
                </p>
                <div className="hair-rx-sheet-wrap">
                  <RoshetaSheet data={p.sheet} signature={p.sheet.signature} />
                </div>
                {p.roshetaUrl && (
                  <p>
                    <a className="btn btn-ghost sm" href={p.roshetaUrl} target="_blank" rel="noopener noreferrer">
                      <ExternalLink size={14} aria-hidden /> {tr('Open, print or save as PDF', 'افتحها أو اطبعها أو احفظها PDF')}
                    </a>
                  </p>
                )}
              </div>
            ) : (
              // Reports published before 2026-12-13 have no sheet: the list, as before.
              <div key={i} className="hair-card flat">
                <p className="dim hair-small">
                  {fmtDate(p.date, locale)} · {p.doctorName}
                  {p.diagnosis ? ` · ${p.diagnosis}` : ''}
                </p>
                <ol>
                  {p.items.map((it, j) => (
                    <li key={j} dir="auto">
                      <b>{it.name}</b> {[it.dosage, it.frequency, it.duration, it.instructions].filter(Boolean).join(' · ')}
                    </li>
                  ))}
                </ol>
                {p.notes && (
                  <p className="hair-small" dir="auto">
                    {p.notes}
                  </p>
                )}
                {p.roshetaUrl && (
                  <a href={p.roshetaUrl} target="_blank" rel="noreferrer">
                    {tr('Open the prescription', 'افتح الوصفة')}
                  </a>
                )}
              </div>
            ),
          )}
        </section>
      )}

      {(report.recommendations || report.followUp.date || report.followUp.notes) && (
        <section>
          <h3>{tr('Next steps', 'الخطوات التالية')}</h3>
          {report.recommendations && (
            <p dir="auto" style={{ whiteSpace: 'pre-wrap' }}>
              {report.recommendations}
            </p>
          )}
          {report.followUp.date && (
            <p>
              <b>{tr('Next visit', 'الزيارة القادمة')}:</b> {fmtDate(report.followUp.date, locale)}
            </p>
          )}
          {report.followUp.notes && (
            <p dir="auto" style={{ whiteSpace: 'pre-wrap' }}>
              {report.followUp.notes}
            </p>
          )}
        </section>
      )}

      {hasResults && (
        <details className="hair-plain-words">
          <summary>{tr('Words used in this report', 'كلمات في هذا التقرير')}</summary>
          <dl>
            {GLOSSARY.map((g) => (
              <div key={g.term.en}>
                <dt>{pick(g.term)}</dt>
                <dd>{pick(g.text)}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}

      <p className="hair-disclaimer">
        {tr(
          'This report was prepared and approved by your doctor. Image measurements are estimates that depend on how the photo was taken. Contact the clinic with any questions; do not change treatment without your doctor.',
          'أعدّ هذا التقرير طبيبك واعتمده. قياسات الصور تقديرية وتعتمد على طريقة التصوير. تواصل مع العيادة لأي سؤال؛ لا تغيّر العلاج دون طبيبك.',
        )}
      </p>
    </article>
  );
}

function PhotoResults({ snap, n, items, open, setOpen }: { snap: Snap; n: number; items: Item[]; open: string | null; setOpen: (v: string | null) => void }) {
  const { tr, pick, locale } = useTr();
  const name = snap.label || pick(snap.regionName);
  return (
    <div className="hair-plain-photo hair-card flat">
      <div className="hair-plain-photo-head">
        <div className="snap hair-plain-thumb">
          <ZoomThumb id={snap.imageId} open={open} setOpen={setOpen} label={name} />
        </div>
        <div>
          <b dir="auto">
            {tr('Photo', 'صورة')} {n} · {name}
          </b>
          <div className="dim hair-small">
            {fmtDate(snap.assessmentDate, locale)}
            {snap.treatmentMonth !== null ? ` · ${tr('month', 'الشهر')} ${snap.treatmentMonth}` : ''}
          </div>
          {snap.note && (
            <p className="hair-small" dir="auto">
              {snap.note}
            </p>
          )}
        </div>
      </div>
      {items.length > 0 && <Results items={items} />}
    </div>
  );
}

function Results({ items }: { items: Item[] }) {
  const { tr } = useTr();
  const main = items.filter((i) => i.plain.main);
  const more = items.filter((i) => !i.plain.main);
  // A photo with only "more" results shows them directly.
  const first = main.length ? main : more;
  const rest = main.length ? more : [];
  return (
    <>
      <div className="hair-plain-results">
        {first.map((i, k) => (
          <Result key={k} item={i} />
        ))}
      </div>
      {rest.length > 0 && (
        <details className="hair-plain-more">
          <summary>{tr(`More details (${rest.length})`, `تفاصيل أكثر (${rest.length})`)}</summary>
          <div className="hair-plain-results">
            {rest.map((i, k) => (
              <Result key={k} item={i} />
            ))}
          </div>
        </details>
      )}
    </>
  );
}

const STEP_WORDS = [
  { en: 'Low', ar: 'منخفض' },
  { en: 'Moderate', ar: 'متوسط' },
  { en: 'Clear', ar: 'واضح' },
];

function Result({ item }: { item: Item }) {
  const { tr, pick } = useTr();
  const p = item.plain;
  const meter = p.meter;
  return (
    <div className={`hair-plain-item${p.withheld ? ' withheld' : ''}`}>
      <div className="hair-plain-top">
        <b className="hair-plain-title" dir="auto">
          {pick(p.title)}
        </b>
        {p.big && (
          <span className="hair-plain-big">
            <b>{pick(p.big)}</b>
            {p.unit && <span className="dim"> {pick(p.unit)}</span>}
          </span>
        )}
      </div>
      {meter?.kind === 'bar' && (
        <div className="hair-plain-bar" aria-hidden>
          <span style={{ width: `${Math.max(2, Math.min(100, meter.share * 100))}%` }} />
        </div>
      )}
      {meter?.kind === 'steps' && (
        <div className="hair-plain-steps" aria-hidden>
          {STEP_WORDS.map((w, i) => (
            <span key={i} className={i === meter.level ? 'on' : ''}>
              {pick(w)}
            </span>
          ))}
        </div>
      )}
      <p className="hair-plain-line" dir="auto">
        {pick(p.line)}
      </p>
      {p.meaning && (
        <p className="dim hair-small">
          <b>{tr('What this is: ', 'ما هذا: ')}</b>
          {pick(p.meaning)}
        </p>
      )}
      {p.overTime && (
        <p className="dim hair-small">
          <b>{tr('Next time: ', 'في المرة القادمة: ')}</b>
          {pick(p.overTime)}
        </p>
      )}
      {item.note && (
        <p className="hair-plain-doctor hair-small" dir="auto">
          <b>{tr('Your doctor: ', 'طبيبك: ')}</b>
          {item.note}
        </p>
      )}
    </div>
  );
}

function ZoomThumb({ id, open, setOpen, label }: { id: string; open: string | null; setOpen: (v: string | null) => void; label: string }) {
  const { tr } = useTr();
  const [view, setView] = useState<View>(FIT);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  return (
    <>
      <button type="button" onClick={() => setOpen(id)} style={{ padding: 0, border: 0, background: 'none', cursor: 'zoom-in', display: 'block', width: '100%' }} aria-label={`${tr('Enlarge', 'تكبير')}: ${label}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={mediaUrl(id, 'thumb')} alt={label} loading="lazy" />
      </button>
      {open === id && (
        <div className="hair-dialog" role="dialog" aria-modal="true" aria-label={label} onClick={(e) => e.target === e.currentTarget && setOpen(null)}>
          <div style={{ width: 'min(1100px, 100%)' }}>
            <div className="hair-row between">
              <b>{label}</b>
              <button type="button" className="btn btn-ghost sm" onClick={() => setOpen(null)}>
                {tr('Close', 'إغلاق')}
              </button>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {!size && <img src={mediaUrl(id, 'processed')} alt="" style={{ display: 'none' }} onLoad={(e) => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} />}
            {size && <ImageViewer imageId={id} width={size.w} height={size.h} view={view} onView={setView} tall />}
          </div>
        </div>
      )}
    </>
  );
}
