import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { checkCode, canWritePrescriptions, contentHash, WRITER_EMAILS } from '@/lib/hair/rosheta';
import { directions, readItems } from '@/lib/hair/repo/prescriptions';
import { maskEmail } from '@/lib/hair/repo/patients';
import { autoLinkChoice } from '@/lib/hair/repo/sharing';

/**
 * Prescriptions signed from Hair Analysis must be signed exactly as Rosheta
 * signs (the website re-checks the hash every time the sheet opens), only by
 * Rosheta's writer accounts; and New report's account search and automatic
 * linking.
 */

describe('Rosheta signing from Hair Analysis', () => {
  it('hashes exactly as the website does', () => {
    // Expected value computed with the website's own lib/rosheta/signing.ts
    // (dr-maher-production-v6) on 2026-12-13 for this content.
    const hash = contentHash({
      token: 'AbCdEfGhIjKlMnOpQrStUvWxYz012345',
      authorName: 'Dr. Maher Mahmoud',
      patientName: 'محمد أحمد',
      patientAge: '34',
      diagnosis: 'Androgenetic alopecia',
      items: [
        { name: 'Minoxidil 5% lotion', directions: '1 ml on dry scalp, every night, 3 months' },
        { name: 'شامبو كيتوكونازول', directions: 'مرتين أسبوعياً' },
      ],
      notes: null,
      textSize: 'normal',
      scanSha256: null,
      signatureId: 'csig0000000000000000000001',
      signedAt: '2026-12-13T10:15:30.123Z',
    });
    assert.equal(hash, '562cea8183ca5cf2864bc597ccddd19c014d7208dd7f5bcb2e9c4c7955397918');
    assert.equal(checkCode(hash), '562C-EA81-83CA');
    assert.equal(checkCode(null), null);
  });

  it('lets only Rosheta’s writer accounts sign, with a verified email', () => {
    assert.deepEqual([...WRITER_EMAILS], ['maher@drmahermahmoud.com', 'eyad@drmahermahmoud.com', 'clinic@drmahermahmoud.com']);
    assert.equal(canWritePrescriptions({ email: 'maher@drmahermahmoud.com', emailVerified: true }), true);
    assert.equal(canWritePrescriptions({ email: ' Clinic@DrMaherMahmoud.com ', emailVerified: true }), true);
    assert.equal(canWritePrescriptions({ email: 'maher@drmahermahmoud.com', emailVerified: false }), false);
    assert.equal(canWritePrescriptions({ email: 'nurse@drmahermahmoud.com', emailVerified: true }), false);
    assert.equal(canWritePrescriptions(null), false);
  });

  it('keeps the pop-up’s one "how to use it" line whole, up to Rosheta’s 240 characters', () => {
    const long = 'x'.repeat(230);
    const [item] = readItems([{ name: 'Minoxidil 5%', instructions: long }]);
    assert.equal(item.instructions, long);
    assert.equal(directions(item, 'en'), long);
    assert.equal(directions({ name: 'A', dosage: '1 ml', frequency: 'nightly', duration: '', instructions: 'dry scalp' }, 'ar'), '1 ml، nightly، dry scalp');
    assert.throws(() => readItems([{ name: 'A', instructions: 'y'.repeat(241) }]));
  });
});

describe('New report patient search and account linking', () => {
  it('masks clinic account emails', () => {
    assert.equal(maskEmail('sara.ahmed@gmail.com'), 's••••@gmail.com');
    assert.equal(maskEmail(''), '');
    assert.equal(maskEmail('not-an-email'), '');
  });

  it('links a new account to its one record by verified phone, and never guesses between several', () => {
    assert.equal(autoLinkChoice([{ id: 'r1' }], false), 'r1');
    assert.equal(autoLinkChoice([], false), null);
    // A family sharing one phone: the patient chooses with a code instead.
    assert.equal(autoLinkChoice([{ id: 'r1' }, { id: 'r2' }], false), null);
    // The account already has a record: two records for one person are merged by an admin, never automatically.
    assert.equal(autoLinkChoice([{ id: 'r1' }], true), null);
  });
});
