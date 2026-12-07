import { audit } from '../audit';
import { query, queryOne, transaction } from '../db';
import { badRequest, conflict, HairHttpError, notFound } from '../http';
import { isRegion, regionName } from '../regions';
import { hashToken, isToken, newToken, uuid } from '../tokens';
import { addImage, assertEditable, getAssessment, type ImageMeta } from './assessments';

/**
 * Laptop → phone capture (QR). The QR holds a random token for this session
 * only — never a login. The first device to open it claims it and gets a
 * device secret (cookie); any other device is refused. A session lasts 15
 * minutes from the last activity, 2 hours at most, and the doctor can end it.
 */

const IDLE_MIN = 15;
const MAX_HOURS = 2;

interface SessionRow {
  id: string;
  token_hash: string;
  device_hash: string | null;
  assessment_id: string;
  doctor_email: string;
  doctor_name: string;
  region: string | null;
  device_label: string | null;
  claimed_at: Date | null;
  last_seen_at: Date | null;
  expires_at: Date;
  ended_at: Date | null;
  created_at: Date;
}

function stateOf(s: SessionRow): 'waiting' | 'connected' | 'ended' | 'expired' {
  if (s.ended_at) return 'ended';
  if (new Date(s.expires_at).getTime() <= Date.now()) return 'expired';
  return s.claimed_at ? 'connected' : 'waiting';
}

export async function createCaptureSession(
  doctor: { email: string; name: string },
  assessmentId: string,
  region: string | null,
  origin: string,
) {
  if (region && !isRegion(region)) throw badRequest('Unknown scalp region.');
  const a = await getAssessment(assessmentId);
  assertEditable(a);
  // One live session per assessment: starting a new one ends the old.
  await query(`UPDATE hair_capture_sessions SET ended_at = now() WHERE assessment_id = $1 AND ended_at IS NULL`, [assessmentId]);
  const token = newToken();
  const id = uuid();
  await query(
    `INSERT INTO hair_capture_sessions (id, token_hash, assessment_id, doctor_email, doctor_name, region, expires_at)
     VALUES ($1,$2,$3,$4,$5,$6, now() + make_interval(mins => $7))`,
    [id, hashToken(token, 'hair-capture'), assessmentId, doctor.email, doctor.name, region, IDLE_MIN],
  );
  await audit({ actor: doctor.email, action: 'capture.start', entity: 'capture_session', entityId: id, patientId: a.patient_id });
  const row = await queryOne<SessionRow>('SELECT * FROM hair_capture_sessions WHERE id = $1', [id]);
  return { id, url: `${origin}/hair/capture/${token}`, expiresAt: row!.expires_at };
}

/** Doctor's view (polled by the laptop). */
export async function captureSessionState(id: string) {
  const s = await queryOne<SessionRow>('SELECT * FROM hair_capture_sessions WHERE id = $1', [id]);
  if (!s) throw notFound();
  const images = await query<{ id: string; region: string; created_at: Date }>(
    'SELECT id, region, created_at FROM hair_images WHERE capture_session_id = $1 AND deleted_at IS NULL ORDER BY created_at',
    [id],
  );
  return {
    id: s.id,
    assessmentId: s.assessment_id,
    state: stateOf(s),
    region: s.region,
    deviceLabel: s.device_label,
    lastSeenAt: s.last_seen_at,
    expiresAt: s.expires_at,
    uploads: images.map((i) => ({ id: i.id, region: i.region, at: i.created_at })),
  };
}

export async function endCaptureSession(actor: string, id: string) {
  const s = await queryOne<SessionRow & { patient_id: string }>(
    `UPDATE hair_capture_sessions c SET ended_at = now() FROM hair_assessments a
      WHERE c.id = $1 AND a.id = c.assessment_id AND c.ended_at IS NULL RETURNING c.*, a.patient_id`,
    [id],
  );
  if (!s) return;
  await audit({ actor, action: 'capture.end', entity: 'capture_session', entityId: id, patientId: s.patient_id });
}

async function byToken(token: string): Promise<SessionRow> {
  if (!isToken(token)) throw notFound();
  const s = await queryOne<SessionRow>('SELECT * FROM hair_capture_sessions WHERE token_hash = $1', [hashToken(token, 'hair-capture')]);
  if (!s) throw notFound();
  const state = stateOf(s);
  if (state === 'ended') throw new HairHttpError(410, 'ended', 'This capture session was ended. Scan a new QR code.');
  if (state === 'expired') throw new HairHttpError(410, 'expired', 'This capture session expired. Scan a new QR code.');
  return s;
}

async function touch(id: string) {
  await query(
    `UPDATE hair_capture_sessions SET last_seen_at = now(),
        expires_at = least(created_at + make_interval(hours => $2), now() + make_interval(mins => $3))
      WHERE id = $1 AND ended_at IS NULL`,
    [id, MAX_HOURS, IDLE_MIN],
  );
}

/**
 * The phone opens the QR link. Unclaimed → this device claims it (returns the
 * device secret for a cookie). Claimed → only the same device gets in.
 */
export async function claimCaptureSession(token: string, deviceSecret: string | null, deviceLabel: string | null) {
  const s = await byToken(token);
  if (s.device_hash) {
    if (!deviceSecret || hashToken(deviceSecret, 'hair-capture-device') !== s.device_hash) {
      throw conflict('This QR code is already in use on another device.', 'claimed_elsewhere');
    }
    await touch(s.id);
    return { deviceSecret: null as string | null };
  }
  const secret = newToken();
  const claimed = await transaction(async (tx) => {
    const res = await tx.query(
      `UPDATE hair_capture_sessions SET device_hash = $2, device_label = $3, claimed_at = now(), last_seen_at = now()
        WHERE id = $1 AND device_hash IS NULL AND ended_at IS NULL`,
      [s.id, hashToken(secret, 'hair-capture-device'), deviceLabel],
    );
    return res.rowCount === 1;
  });
  if (!claimed) throw conflict('This QR code is already in use on another device.', 'claimed_elsewhere');
  const a = await getAssessment(s.assessment_id);
  await audit({ actor: `device:${s.id}`, action: 'capture.claim', entity: 'capture_session', entityId: s.id, patientId: a.patient_id });
  await touch(s.id);
  return { deviceSecret: secret };
}

async function deviceSession(token: string, deviceSecret: string | null): Promise<SessionRow> {
  const s = await byToken(token);
  if (!s.device_hash || !deviceSecret || hashToken(deviceSecret, 'hair-capture-device') !== s.device_hash) {
    throw new HairHttpError(403, 'not_this_device', 'Open the QR code on this phone again.');
  }
  return s;
}

/** What the phone shows: no patient name or record details, only what it needs to capture. */
export async function phoneState(token: string, deviceSecret: string | null) {
  const s = await deviceSession(token, deviceSecret);
  await touch(s.id);
  const uploads = await query<{ id: string; region: string; custom_region: string | null; created_at: Date }>(
    'SELECT id, region, custom_region, created_at FROM hair_images WHERE capture_session_id = $1 AND deleted_at IS NULL ORDER BY created_at',
    [s.id],
  );
  return {
    doctorName: s.doctor_name,
    region: s.region,
    expiresAt: (await queryOne<{ expires_at: Date }>('SELECT expires_at FROM hair_capture_sessions WHERE id = $1', [s.id]))!.expires_at,
    uploads: uploads.map((u) => ({
      id: u.id,
      region: u.region,
      regionName: { en: regionName(u.region, u.custom_region, 'en'), ar: regionName(u.region, u.custom_region, 'ar') },
      at: u.created_at,
    })),
  };
}

export async function phoneUpload(
  token: string,
  deviceSecret: string | null,
  bytes: Buffer,
  meta: Pick<ImageMeta, 'region' | 'customRegion' | 'fieldOfViewMm' | 'label' | 'captureMeta' | 'capturedAt'>,
) {
  const s = await deviceSession(token, deviceSecret);
  const row = await addImage(`device:${s.id}`, s.doctor_email, s.assessment_id, bytes, {
    ...meta,
    source: 'phone',
    treatmentMonth: null,
    note: null,
    replaces: null,
    captureSessionId: s.id,
  });
  await touch(s.id);
  return { id: row.id, region: row.region };
}

/** The phone may end its own session. */
export async function phoneEnd(token: string, deviceSecret: string | null) {
  const s = await deviceSession(token, deviceSecret);
  await endCaptureSession(`device:${s.id}`, s.id);
}

/** Media route: may this device (its cookie) see this image — one it uploaded in its own live session? */
export async function deviceMayView(imageId: string, deviceSecret: string | null): Promise<boolean> {
  if (!deviceSecret) return false;
  const row = await queryOne(
    `SELECT 1 AS ok FROM hair_images i JOIN hair_capture_sessions s ON s.id = i.capture_session_id
      WHERE i.id = $1 AND s.device_hash = $2 AND s.ended_at IS NULL AND s.expires_at > now()`,
    [imageId, hashToken(deviceSecret, 'hair-capture-device')],
  );
  return Boolean(row);
}
