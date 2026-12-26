import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import sharp from 'sharp';
import { standardScene } from './helpers/hair-synthetic';

/**
 * The doctor-to-patient flow, end to end through the server layer, against a
 * real Postgres. Runs only with TEST_DATABASE_URL set to a THROWAWAY database
 * that has the website schema plus db/001_hair_analysis.sql (it truncates the
 * hair_* tables and writes test accounts). Never point it at the shared database.
 */

const DB = process.env.TEST_DATABASE_URL;
const skip = !DB ? 'TEST_DATABASE_URL not set' : /neon\.tech|amazonaws|vercel/i.test(DB) ? 'TEST_DATABASE_URL looks like a hosted database' : false;

type Repo = {
  db: typeof import('@/lib/hair/db');
  patients: typeof import('@/lib/hair/repo/patients');
  assessments: typeof import('@/lib/hair/repo/assessments');
  sharing: typeof import('@/lib/hair/repo/sharing');
  rx: typeof import('@/lib/hair/repo/prescriptions');
  capture: typeof import('@/lib/hair/repo/capture');
  quick: typeof import('@/lib/hair/repo/quick');
  staff: typeof import('@/lib/hair/repo/staff');
  auth: typeof import('@/lib/hair/auth');
};

describe('hair flow (database)', { skip }, () => {
  let r: Repo;
  let mediaDir: string;
  const doctor = { email: 'test.doctor@drmahermahmoud.com', name: 'Dr Test' };
  const doctorAccount = { id: 'test-doctor-acc', name: 'Dr Test', email: doctor.email, emailVerified: true, phone: '201000000001', phoneVerified: true, countryCode: 'EG' };
  const patientAccount = { id: 'test-patient-acc', name: 'Test Patient', email: 'p@example.com', emailVerified: true, phone: '201000000002', phoneVerified: true, countryCode: 'EG' };
  const strangerAccount = { id: 'test-stranger-acc', name: 'Other', email: 'o@example.com', emailVerified: true, phone: '201000000003', phoneVerified: true, countryCode: 'EG' };
  const codes: string[] = [];
  const realLog = console.log;
  let png: Buffer;

  before(async () => {
    mediaDir = mkdtempSync(path.join(tmpdir(), 'hair-media-'));
    process.env.DATABASE_URL = DB;
    process.env.HAIR_LOCAL_MEDIA_DIR = mediaDir;
    delete process.env.HAIR_CODE_SECRET;
    delete process.env.HAIR_BLOB_READ_WRITE_TOKEN;
    console.log = (...args: unknown[]) => {
      const m = String(args[0] ?? '').match(/verification code for .*: (\d{6})$/);
      if (m) codes.push(m[1]);
      else realLog(...args);
    };
    r = {
      db: await import('@/lib/hair/db'),
      patients: await import('@/lib/hair/repo/patients'),
      assessments: await import('@/lib/hair/repo/assessments'),
      sharing: await import('@/lib/hair/repo/sharing'),
      rx: await import('@/lib/hair/repo/prescriptions'),
      capture: await import('@/lib/hair/repo/capture'),
      quick: await import('@/lib/hair/repo/quick'),
      staff: await import('@/lib/hair/repo/staff'),
      auth: await import('@/lib/hair/auth'),
    };
    const { query } = r.db;
    await query(`TRUNCATE hair_audit_log, hair_capture_sessions, hair_tracking_sessions, hair_verification_codes, hair_tracking_links,
                 hair_report_images, hair_reports, hair_prescriptions, hair_comparisons, hair_findings, hair_detections, hair_analyses,
                 hair_images, hair_assessments, hair_patients, hair_staff CASCADE`);
    await query(`DELETE FROM prescriptions WHERE author_id LIKE 'test-%'`);
    await query(`DELETE FROM "Patient" WHERE id LIKE 'test-%'`);
    await query(`DELETE FROM rate_limits`);
    for (const a of [doctorAccount, patientAccount, strangerAccount]) {
      await query(
        `INSERT INTO "Patient" (id, name, country_code, phone, email, password_hash, "phoneVerified", "emailVerified", "updatedAt")
         VALUES ($1,$2,'EG',$3,$4,'x',true,true,now())`,
        [a.id, a.name, a.phone, a.email],
      );
    }
    // Only the clinic's prescription accounts may sign, with the signature Dr. Maher drew on Rosheta (lib/hair/rosheta.ts).
    await query(
      `INSERT INTO "Patient" (id, name, country_code, phone, email, password_hash, "phoneVerified", "emailVerified", "updatedAt")
       VALUES ('test-signer-acc','Dr Signer','EG','201000000004','maher@drmahermahmoud.com','x',true,true,now())`,
    );
    const drawn = await sharp({ create: { width: 40, height: 20, channels: 4, background: '#123' } }).png().toBuffer();
    await query(`INSERT INTO rosheta_signatures (id, signer_id, image, width, height) VALUES ('test-signature', 'test-signer-acc', $1, 40, 20)`, [drawn]);
    const scene = standardScene();
    png = await sharp(Buffer.from(scene.image.rgb), { raw: { width: scene.image.width, height: scene.image.height, channels: 3 } }).png().toBuffer();
  });

  after(async () => {
    console.log = realLog;
    await r?.db.closePool();
    rmSync(mediaDir, { recursive: true, force: true });
  });

  const proposed = async (id: string) => (await r.assessments.getAssessmentFull(id)).findings.filter((f) => f.review === 'proposed') as { id: string; key: string; image_id: string }[];
  /** The doctor says "right" to each result, leaving `except` unchecked. */
  const acceptEach = async (id: string, except = 0) => {
    const list = await proposed(id);
    for (const f of list.slice(0, list.length - except)) await r.assessments.reviewFinding(doctor.email, f.id, { review: 'accepted', value: null, note: undefined, share: null });
  };

  let patientId = '';
  let assessmentId = '';
  let imageId = '';
  let reportId = '';

  it('creates a record without an account and an assessment', async () => {
    const p = await r.patients.createPatient(doctor.email, {
      name: 'Hair Test', phone: patientAccount.phone, countryCode: 'EG', birthYear: 1990, sex: 'male', notes: null, attachAccount: false,
    });
    patientId = p.id;
    assert.equal(p.account_id, null);
    assessmentId = await r.assessments.createAssessment(doctor, { patientId, date: '2026-12-01', treatmentMonth: 0, previousAssessmentId: null });
    const a = await r.assessments.getAssessment(assessmentId);
    assert.equal(a.status, 'draft');
  });

  it('stores an upload privately and moves the status forward', async () => {
    const row = await r.assessments.addImage(doctor.email, doctor.email, assessmentId, png, {
      region: 'crown', customRegion: null, source: 'upload', capturedAt: null, fieldOfViewMm: 8, treatmentMonth: null,
      label: 'Baseline', note: null, captureMeta: {}, replaces: null,
    });
    imageId = row.id;
    assert.match(row.original_path, /^hair\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/original\.png$/);
    assert.equal((await r.assessments.getAssessment(assessmentId)).status, 'images_uploaded');
  });

  it('analyses, proposes findings, and will not approve until every proposal is reviewed', async () => {
    const result = await r.assessments.analyseImage(doctor.email, imageId, null);
    assert.ok(result);
    const full = await r.assessments.getAssessmentFull(assessmentId);
    assert.equal(full.assessment.status, 'awaiting_review');
    assert.ok(full.findings.length > 3, 'findings proposed');
    assert.ok(full.findings.every((f) => f.review === 'proposed'));
    await assert.rejects(r.assessments.approveAssessment(doctor.email, assessmentId), /review/i);
    // All but one is still not enough.
    await acceptEach(assessmentId, 1);
    await assert.rejects(r.assessments.approveAssessment(doctor.email, assessmentId), /1 AI finding still needs your review/);
    await acceptEach(assessmentId);
    await r.assessments.approveAssessment(doctor.email, assessmentId);
    assert.equal((await r.assessments.getAssessment(assessmentId)).status, 'approved');
    await assert.rejects(
      r.assessments.addImage(doctor.email, doctor.email, assessmentId, png, {
        region: 'crown', customRegion: null, source: 'upload', capturedAt: null, fieldOfViewMm: null, treatmentMonth: null, label: null, note: null, captureMeta: {}, replaces: null,
      }),
      /approved|locked|reopen/i,
    );
  });

  it('approves a prescription into Rosheta, and revoking withdraws it there too', async () => {
    const signerAccount = { ...doctorAccount, id: 'test-signer-acc', email: 'maher@drmahermahmoud.com' };
    const draft = await r.rx.createPrescription(doctor, {
      patientId, assessmentId, language: 'en', diagnosis: 'Androgenetic alopecia', notes: null,
      items: [{ name: 'Minoxidil 5%', dosage: '1 ml', frequency: 'twice daily', duration: '6 months', instructions: 'on dry scalp' }],
    });
    await assert.rejects(r.rx.approvePrescription({ email: doctor.email, account: doctorAccount }, draft.id), /Only Dr\. Maher/);
    const approved = await r.rx.approvePrescription({ email: doctor.email, account: signerAccount }, draft.id);
    assert.equal(approved.status, 'approved');
    assert.match(approved.roshetaUrl ?? '', /^https:\/\/rosheta\.drmahermahmoud\.com\/p\/[A-Za-z0-9_-]{32}$/);
    const rosheta = await r.db.queryOne<{ items: { name: string; directions: string }[]; revoked_at: Date | null }>(
      'SELECT items, revoked_at FROM prescriptions WHERE author_id = $1', [signerAccount.id],
    );
    assert.equal(rosheta?.items[0].directions, '1 ml, twice daily, 6 months, on dry scalp');
    await r.rx.updatePrescription(doctor.email, draft.id, { share: true });
    await assert.rejects(r.rx.updatePrescription(doctor.email, draft.id, { notes: 'x' }), /approved/i);

    const second = await r.rx.createPrescription(doctor, { patientId, assessmentId: null, language: 'ar', diagnosis: null, notes: 'Shampoo', items: [] });
    const approved2 = await r.rx.approvePrescription({ email: doctor.email, account: signerAccount }, second.id);
    const revoked = await r.rx.revokePrescription(doctor.email, second.id);
    assert.equal(revoked.status, 'revoked');
    const row = await r.db.queryOne<{ revoked_at: Date | null }>('SELECT revoked_at FROM prescriptions WHERE token = $1', [approved2.roshetaUrl!.split('/').pop()]);
    assert.ok(row?.revoked_at, 'Rosheta link withdrawn');
  });

  it('publishes only what the doctor chose; nothing private reaches the snapshot', async () => {
    await r.assessments.updateImage(doctor.email, imageId, { share: true });
    await r.assessments.updateAssessment(doctor.email, assessmentId, { follow_up_date: '2027-03-01' });
    reportId = await r.sharing.createReport(doctor.email, patientId, assessmentId, 'Baseline');
    const { snapshot, imageIds, excluded } = await r.sharing.buildSnapshot(reportId);
    assert.deepEqual(imageIds, [imageId]);
    assert.equal(excluded.length, 0);
    assert.equal(snapshot.prescriptions.length, 1);
    const text = JSON.stringify(snapshot);
    for (const secret of ['confidence', 'clinical', 'original_path', 'processed_path', patientAccount.phone, 'doctor_email']) {
      assert.ok(!text.includes(secret), `snapshot must not contain ${secret}`);
    }
    // Not published yet: the patient sees nothing.
    assert.equal(await r.sharing.imagePublishedFor(imageId, [patientId]), false);
    await r.sharing.publishReport(doctor.email, reportId);
    assert.equal(await r.sharing.imagePublishedFor(imageId, [patientId]), true);
    assert.equal((await r.assessments.getAssessment(assessmentId)).status, 'published');
  });

  it('tracking link: the link opens the reports (no code), revocable', async () => {
    const { url } = await r.sharing.createTrackingLink(doctor.email, patientId, 'https://skinscan.test');
    const token = url.split('/').pop()!;
    assert.ok(!url.includes(patientAccount.phone), 'phone never in the URL');
    assert.equal(await r.sharing.trackingSessionPatient(token, null), null);
    const sent = codes.length;

    const { session, patient } = await r.sharing.openTrackingLink(token, '1.1.1.1');
    assert.equal(patient.id, patientId);
    assert.equal(codes.length, sent, 'opening a link sends no code');
    const seen = await r.sharing.trackingSessionPatient(token, session);
    assert.equal(seen?.id, patientId);
    assert.deepEqual(await r.sharing.patientIdsForTrackingSession(session), [patientId]);
    const reports = await r.sharing.publishedReports([patientId]);
    assert.equal(reports.length, 1);
    await assert.rejects(r.sharing.openTrackingLink('x'.repeat(43), '1.1.1.1'), /Not found/, 'an unknown link opens nothing');

    const link = (await r.sharing.listTrackingLinks(patientId))[0] as { id: string };
    await r.sharing.revokeTrackingLink(doctor.email, link.id);
    await assert.rejects(r.sharing.openTrackingLink(token, '1.1.1.1'), /Not found/);
    assert.deepEqual(await r.sharing.patientIdsForTrackingSession(session), []);
  });

  it('five wrong codes end a code (account linking)', async () => {
    await r.sharing.startAccountLink(patientAccount, patientId, 'ar');
    const code = codes.pop()!;
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) await assert.rejects(r.sharing.finishAccountLink(patientAccount, patientId, wrong), /not correct/);
    await assert.rejects(r.sharing.finishAccountLink(patientAccount, patientId, code), /not correct/);
  });

  it('account linking needs the account’s verified phone AND a code to the record’s phone', async () => {
    assert.deepEqual(await r.sharing.linkCandidates(strangerAccount), []);
    assert.deepEqual(await r.sharing.linkCandidates({ ...patientAccount, phoneVerified: false }), []);
    const candidates = await r.sharing.linkCandidates(patientAccount);
    assert.equal(candidates.length, 1);
    await assert.rejects(r.sharing.startAccountLink(strangerAccount, patientId, 'en'), /Not found/);
    await r.sharing.startAccountLink(patientAccount, patientId, 'en');
    const code = codes.pop()!;
    await assert.rejects(r.sharing.finishAccountLink(strangerAccount, patientId, code), /Not found/);
    await r.sharing.finishAccountLink(patientAccount, patientId, code);
    assert.deepEqual(await r.sharing.patientIdsForAccount(patientAccount.id), [patientId]);
    assert.deepEqual(await r.sharing.patientIdsForAccount(strangerAccount.id), []);
  });

  it('patient isolation: another patient cannot see this image', async () => {
    const other = await r.patients.createPatient(doctor.email, {
      name: 'Someone Else', phone: strangerAccount.phone, countryCode: 'EG', birthYear: null, sex: null, notes: null, attachAccount: true,
    });
    assert.equal(other.account_id, strangerAccount.id);
    assert.equal(await r.sharing.imagePublishedFor(imageId, await r.sharing.patientIdsForAccount(strangerAccount.id)), false);
  });

  it('comparisons: same region only, history never overwritten', async () => {
    const second = await r.assessments.createAssessment(doctor, { patientId, date: '2027-03-01', treatmentMonth: 3, previousAssessmentId: null });
    assert.equal((await r.assessments.getAssessment(second)).previous_assessment_id, assessmentId);
    const crown2 = await r.assessments.addImage(doctor.email, doctor.email, second, png, {
      region: 'crown', customRegion: null, source: 'upload', capturedAt: null, fieldOfViewMm: 8, treatmentMonth: null, label: null, note: null, captureMeta: {}, replaces: null,
    });
    const vertex = await r.assessments.addImage(doctor.email, doctor.email, second, png, {
      region: 'vertex', customRegion: null, source: 'upload', capturedAt: null, fieldOfViewMm: 8, treatmentMonth: null, label: null, note: null, captureMeta: {}, replaces: null,
    });
    await assert.rejects(r.sharing.createComparison(doctor.email, { beforeId: imageId, afterId: vertex.id, title: null, note: null, viewState: {} }), /same scalp region/);
    const cmp = await r.sharing.createComparison(doctor.email, { beforeId: imageId, afterId: crown2.id, title: 'Crown', note: null, viewState: { zoom: 2 } });
    assert.ok(cmp);
    assert.equal(crown2.treatment_month, 3);
    // The first visit's image is untouched.
    assert.equal((await r.assessments.getImage(imageId)).review_status, 'approved');
  });

  it('phone capture: single device, uploads land in the assessment, sessions end', async () => {
    const second = (await r.assessments.listPatientAssessments(patientId))[0].id;
    const s = await r.capture.createCaptureSession(doctor, second, 'frontal', 'https://skinscan.test');
    const token = s.url.split('/').pop()!;
    const first = await r.capture.claimCaptureSession(token, null, 'iPhone');
    assert.ok(first.deviceSecret);
    await assert.rejects(r.capture.claimCaptureSession(token, null, 'Other phone'), /another device/);
    const again = await r.capture.claimCaptureSession(token, first.deviceSecret, 'iPhone');
    assert.equal(again.deviceSecret, null);
    const state = await r.capture.phoneState(token, first.deviceSecret);
    assert.ok(!JSON.stringify(state).includes('Hair Test'), 'no patient name on the phone');
    const up = await r.capture.phoneUpload(token, first.deviceSecret, png, {
      region: 'frontal', customRegion: null, fieldOfViewMm: null, label: null, captureMeta: { torch: false }, capturedAt: null,
    });
    assert.equal(await r.capture.deviceMayView(up.id, first.deviceSecret), true);
    assert.equal(await r.capture.deviceMayView(imageId, first.deviceSecret), false);
    const laptop = await r.capture.captureSessionState(s.id);
    assert.equal(laptop.state, 'connected');
    assert.equal(laptop.uploads.length, 1);
    await r.capture.endCaptureSession(doctor.email, s.id);
    await assert.rejects(r.capture.phoneState(token, first.deviceSecret), /ended/);
    assert.equal(await r.capture.deviceMayView(up.id, first.deviceSecret), false);
  });

  it('unpublishing hides the images again', async () => {
    await r.sharing.unpublishReport(doctor.email, reportId);
    assert.equal(await r.sharing.imagePublishedFor(imageId, [patientId]), false);
    assert.deepEqual(await r.sharing.publishedReports([patientId]), []);
  });

  it('access: clinic emails are doctors, revoked staff lose access, admins from the list', async () => {
    const admins = new Set(['boss@drmahermahmoud.com']);
    assert.equal(r.auth.decideRole({ email: 'a@drmahermahmoud.com', emailVerified: true }, null, admins), 'doctor');
    assert.equal(r.auth.decideRole({ email: 'a@drmahermahmoud.com', emailVerified: false }, null, admins), null);
    assert.equal(r.auth.decideRole({ email: 'a@drmahermahmoud.com.evil.com', emailVerified: true }, null, admins), null);
    assert.equal(r.auth.decideRole({ email: 'a@sub.drmahermahmoud.com', emailVerified: true }, null, admins), null);
    assert.equal(r.auth.decideRole({ email: 'boss@drmahermahmoud.com', emailVerified: true }, { role: 'doctor', active: false }, admins), 'admin');
    await r.staff.setStaff('boss@drmahermahmoud.com', { email: 'a@drmahermahmoud.com', role: 'doctor', active: false });
    const row = await r.staff.staffRow('a@drmahermahmoud.com');
    assert.equal(r.auth.decideRole({ email: 'a@drmahermahmoud.com', emailVerified: true }, row, admins), null);
    await assert.rejects(r.staff.setStaff('boss@drmahermahmoud.com', { email: 'x@gmail.com', role: 'doctor', active: true }), /Only @drmahermahmoud\.com/);
  });

  it('quick report: two visits, Send publishes photos, results, note and a before/after', async () => {
    const meta = { region: 'vertex', customRegion: null, source: 'upload', capturedAt: null, fieldOfViewMm: 8, treatmentMonth: null, label: null, note: null, captureMeta: {}, replaces: null };
    const p = await r.patients.createPatient(doctor.email, { name: 'Quick Test', phone: '201000000009', countryCode: 'EG', birthYear: null, sex: null, notes: null, attachAccount: false });
    const send = async (date: string, note: string) => {
      const a = await r.assessments.createAssessment(doctor, { patientId: p.id, date, treatmentMonth: null, previousAssessmentId: null });
      const img = await r.assessments.addImage(doctor.email, doctor.email, a, png, meta);
      await r.assessments.analyseImage(doctor.email, img.id, null);
      await acceptEach(a);
      return { a, img, out: await r.quick.quickSend(doctor.email, a, { summary: note, followUpDate: null, origin: 'https://example.test' }) };
    };
    const first = await send('2026-11-01', 'First visit');
    assert.match(first.out.link ?? '', /^https:\/\/example\.test\/hair\/track\/[A-Za-z0-9_-]{43}$/);
    assert.equal((await r.assessments.getAssessment(first.a)).status, 'published');
    assert.equal(first.out.texted, true);
    const second = await send('2026-12-01', 'Second visit');
    const reports = await r.sharing.publishedReports([p.id]);
    assert.equal(reports.length, 2);
    const snap = (await r.sharing.getReport(second.out.reportId)).published_snapshot as import('@/lib/hair/repo/sharing').PatientSnapshot;
    assert.equal(snap.summary, 'Second visit');
    assert.equal(snap.snapshots.length, 1);
    assert.ok(snap.findings.length > 0);
    assert.equal(snap.comparisons.length, 1);
    assert.equal(snap.comparisons[0].before.imageId, first.img.id);
    assert.equal(snap.comparisons[0].after.imageId, second.img.id);
    // Sending again is harmless: same report, still one comparison.
    const again = await r.quick.quickSend(doctor.email, second.a, { summary: null, followUpDate: null, origin: 'https://example.test' });
    assert.equal(again.reportId, second.out.reportId);
    assert.equal((await r.sharing.listComparisons(p.id)).length, 1);
  });

  it('quick report: Send is refused, and nothing is published, until the doctor has checked every result', async () => {
    const meta = { region: 'vertex', customRegion: null, source: 'upload', capturedAt: null, fieldOfViewMm: null, treatmentMonth: null, label: null, note: null, captureMeta: {}, replaces: null };
    const p = await r.patients.createPatient(doctor.email, { name: 'Review Test', phone: '201000000010', countryCode: 'EG', birthYear: null, sex: null, notes: null, attachAccount: false });
    const a = await r.assessments.createAssessment(doctor, { patientId: p.id, date: '2026-12-20', treatmentMonth: null, previousAssessmentId: null });
    const kept = await r.assessments.addImage(doctor.email, doctor.email, a, png, meta);
    const removed = await r.assessments.addImage(doctor.email, doctor.email, a, png, { ...meta, region: 'crown' });
    await r.assessments.analyseImage(doctor.email, kept.id, null);
    await r.assessments.analyseImage(doctor.email, removed.id, null);
    const send = () => r.quick.quickSend(doctor.email, a, { summary: 'note', followUpDate: null, origin: 'https://example.test' });
    const review = (id: string, review: 'accepted' | 'edited' | 'rejected', value: string | null = null) =>
      r.assessments.reviewFinding(doctor.email, id, { review, value, note: undefined, share: null });

    // One result of the photo that will be removed is already accepted.
    await review((await proposed(a)).find((f) => f.image_id === removed.id)!.id, 'accepted');
    await assert.rejects(send(), (e: { code?: string }) => e.code === 'pending_review');
    assert.ok((await proposed(a)).length > 0, 'Send accepted nothing by itself');
    assert.deepEqual(await r.sharing.publishedReports([p.id]), []);

    // A removed photo takes its results with it: none to check, none in the report.
    await r.assessments.deleteImage(doctor.email, removed.id);
    let list = await proposed(a);
    assert.ok(list.length > 3 && list.every((f) => f.image_id === kept.id));

    // Measured again with a real scale: accepted results must be checked again, the doctor's own words stay.
    const own = list.find((f) => f.key === 'hair_coverage')!;
    const thickness = list.find((f) => f.key === 'shaft_thickness')!;
    await review(own.id, 'edited', 'Good cover for this area');
    await review(thickness.id, 'accepted');
    await r.assessments.updateImage(doctor.email, kept.id, { field_of_view_mm: 8 });
    await r.assessments.analyseImage(doctor.email, kept.id, null);
    list = await proposed(a);
    assert.ok(list.some((f) => f.key === 'shaft_thickness' && f.id !== thickness.id), 'the new thickness needs a check');
    assert.ok(!list.some((f) => f.key === 'hair_coverage'), 'the doctor’s own words are not asked about again');

    // Left out, then put back, keeps the doctor's words.
    await review(own.id, 'rejected');
    await review(own.id, 'accepted');
    const leftOut = list.find((f) => f.key === 'openings_without_hair')!;
    await review(leftOut.id, 'rejected');
    await assert.rejects(send(), /still need/);
    await acceptEach(a);
    const out = await send();
    const snap = (await r.sharing.getReport(out.reportId)).published_snapshot as import('@/lib/hair/repo/sharing').PatientSnapshot;
    assert.ok(snap.findings.every((f) => f.imageId === kept.id));
    assert.equal(snap.findings.filter((f) => f.key === 'shaft_thickness').length, 1);
    assert.match(snap.findings.find((f) => f.key === 'shaft_thickness')!.value.en, /µm/);
    assert.equal(snap.findings.find((f) => f.key === 'hair_coverage')!.value.en, 'Good cover for this area');
    assert.equal(snap.findings.find((f) => f.key === 'openings_without_hair'), undefined);
  });

  it('audits actions without names or phone numbers', async () => {
    const rows = await r.db.query<{ details: unknown; action: string }>('SELECT action, details FROM hair_audit_log');
    assert.ok(rows.length > 20);
    const all = JSON.stringify(rows);
    for (const secret of ['Hair Test', patientAccount.phone, 'Minoxidil']) assert.ok(!all.includes(secret), `audit must not contain ${secret}`);
  });
});
