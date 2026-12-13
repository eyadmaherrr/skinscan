/**
 * The clinic's prescription sheet (Rosheta), as the patient and the doctor
 * see it in Hair Analysis.
 *
 * COPY of the website's components/rosheta/PrescriptionSheet.tsx
 * (dr-maher-production-v6): the clinic's template with the prescription
 * written on its lines, positions as fractions of the 1086×1448 template and
 * text sizes in container units. Styles: the "Rosheta sheet" block in
 * app/hair.css. Change both copies together.
 */

export interface SheetData {
  patientName: string;
  patientAge: string | null;
  diagnosis: string | null;
  items: { name: string; directions: string }[];
  notes: string | null;
  /** ISO date; shown as dd/mm/yyyy in Cairo time. */
  createdAt: string;
}

/** Dr. Maher's e-signature on the sheet. */
export interface SheetSignature {
  dataUrl: string | null;
  signedAt: string;
  /** "A1B2-C3D4-E5F6"; null on the preview before signing. */
  checkCode: string | null;
}

export function formatSheetDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Cairo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
}

export default function RoshetaSheet({
  data,
  signature = null,
  bodyRef,
}: {
  data: SheetData;
  signature?: SheetSignature | null;
  /** The Rx area, so the pop-up can tell when the writing no longer fits on the sheet. */
  bodyRef?: React.Ref<HTMLDivElement>;
}) {
  const dense = data.items.length > 6 || (data.notes?.length ?? 0) > 200;
  return (
    <article className={`rx-sheet${dense ? ' is-dense' : ''}${signature ? ' is-signed' : ''}`} dir="ltr" aria-label="Prescription">
      {/* eslint-disable-next-line @next/next/no-img-element -- the clinic's template, printed as is */}
      <img className="rx-template" src="/hair/rosheta-template.webp" alt="" width={1086} height={1448} />
      <span className="rx-field rx-diagnosis" dir="auto">
        {data.diagnosis}
      </span>
      <span className="rx-field rx-name" dir="auto">
        {data.patientName}
      </span>
      <span className="rx-field rx-age" dir="auto">
        {data.patientAge}
      </span>
      <span className="rx-field rx-date">{formatSheetDate(data.createdAt)}</span>

      <div className="rx-body" ref={bodyRef}>
        {data.items.length > 0 && (
          <ol className="rx-items">
            {data.items.map((item, index) => (
              <li key={index}>
                <b dir="auto">{item.name}</b>
                {item.directions && <span dir="auto">{item.directions}</span>}
              </li>
            ))}
          </ol>
        )}
        {data.notes && (
          <p className="rx-notes" dir="auto">
            {data.notes}
          </p>
        )}
      </div>

      {signature && (
        <div className="rx-signature">
          {signature.dataUrl && (
            // eslint-disable-next-line @next/next/no-img-element -- a small data URL; it gets printed
            <img className="rx-signature-img" src={signature.dataUrl} alt="Signature of Dr. Maher Mahmoud" />
          )}
          <span className="rx-signature-text">
            E-signed by Dr. Maher Mahmoud · {formatSheetDate(signature.signedAt)}
            {signature.checkCode && (
              <>
                <br />
                Check code {signature.checkCode}
              </>
            )}
          </span>
        </div>
      )}
    </article>
  );
}
