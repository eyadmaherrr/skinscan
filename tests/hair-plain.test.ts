import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { standardScene, synthImage } from './helpers/hair-synthetic';
import { hairCvEngine } from '@/lib/hair-ai/engine';
import { findingKey, plainFinding, shareWords } from '@/lib/hair/plain';

/**
 * The patient report's plain wording (lib/hair/plain.ts). It reads values
 * back from the engine's text, so these tests run the engine and check that
 * every result it produces is understood — if the engine's wording changes,
 * they fail instead of the report quietly falling back to technical text.
 */

const bi = (en: string, ar = en) => ({ en, ar });

async function engineFindings(opts: { fieldOfViewMm?: number | null; bright?: boolean } = {}) {
  const { image } = standardScene();
  const img = opts.bright
    ? synthImage({ hairs: [{ x0: 40, y0: 80, x1: 760, y1: 520, width: 10 }, { x0: 60, y0: 500, x1: 740, y1: 90, width: 10 }], scalp: [250, 246, 244] })
    : image;
  const r = await hairCvEngine.analyze({ ...img, fieldOfViewMm: opts.fieldOfViewMm ?? null }, { force: true });
  assert.ok(!r.refused);
  return r.findings;
}

describe('plain-language report wording', () => {
  it('understands every result the engine gives, in pixels and in micrometres', async () => {
    const seen = new Set<string>();
    for (const opts of [{}, { fieldOfViewMm: 4 }, { bright: true }]) {
      for (const f of await engineFindings(opts)) {
        const p = plainFinding({ key: f.key, name: f.name, value: f.value.display });
        seen.add(f.key);
        assert.equal(p.key, f.key);
        assert.ok(p.big !== null || p.withheld, `${f.key}: "${f.value.display.en}" was not understood`);
        assert.notEqual(p.title.en, f.name.en, `${f.key} has no plain title`);
        assert.ok(p.meaning, `${f.key} has no explanation`);
        for (const t of [p.title, p.line, p.meaning]) assert.ok(t.en && t.ar && t.ar !== t.en, `${f.key}: missing Arabic`);
        assert.doesNotMatch(p.line.en, /a\*|Δa|coefficient|px wide|shafts\b/, `${f.key}: technical words in "${p.line.en}"`);
      }
    }
    for (const k of ['visible_hair_count', 'hair_coverage', 'shaft_thickness', 'thin_shaft_share', 'scaling', 'hair_density_cm2']) assert.ok(seen.has(k), `engine gave no ${k}`);
  });

  it('turns numbers into everyday words', () => {
    const cov = plainFinding({ key: 'hair_coverage', name: bi('Scalp area covered by hair'), value: bi('25% of the visible field') });
    assert.equal(cov.big?.en, '25%');
    assert.equal(cov.line.en, 'Hair covers about a quarter of the scalp in this photo.');
    assert.deepEqual(cov.meter, { kind: 'bar', share: 0.25 });
    assert.equal(shareWords(50).en, 'about half');
    assert.equal(shareWords(3).en, 'very little');

    const thin = plainFinding({ key: 'thin_shaft_share', name: bi('Thin (fine) shafts'), value: bi('39% thin, 20% thick (relative to the thickest shafts in this image)') });
    assert.match(thin.line.en, /^About 39 of every 100 hairs in this photo are thin/);

    const red = plainFinding({ key: 'scalp_redness', name: bi('Scalp redness'), value: bi('Redness index a* 14.2 (moderate); 0% of the scalp markedly redder than the rest') });
    assert.equal(red.big?.en, 'Moderate');
    assert.deepEqual(red.meter, { kind: 'steps', level: 1 });

    const none = plainFinding({ key: 'scaling', name: bi('Scale / flaking'), value: bi('No scale-like patches seen') });
    assert.equal(none.line.en, 'No flakes were seen in this photo.');
  });

  it('says plainly when something was not measured, without telling the patient to recapture', () => {
    const p = plainFinding({
      key: 'scaling',
      name: bi('Scale / flaking'),
      value: bi('Not assessed: the scalp is lit so brightly it looks almost white, so pale scale cannot be told from skin. Turn the light down and capture again.'),
    });
    assert.equal(p.withheld, true);
    assert.equal(p.line.en, 'Not measured on this photo: the light was too bright to judge it.');
    assert.equal(p.overTime, null);
  });

  it('keeps a doctor’s own wording, with the plain title around it', () => {
    const edited = plainFinding({ key: 'hair_coverage', name: bi('Scalp area covered by hair'), value: bi('Good coverage, about 30%', 'تغطية جيدة') });
    assert.equal(edited.big, null);
    assert.equal(edited.line.en, 'Good coverage, about 30%');
    assert.equal(edited.title.en, 'How much of the scalp is covered by hair');

    const added = plainFinding({ key: 'doctor', name: bi('Exclamation-mark hairs'), value: bi('A few, crown') });
    assert.equal(added.key, null);
    assert.equal(added.title.en, 'Exclamation-mark hairs');
    assert.equal(added.meaning, null);
  });

  it('reads reports published before results carried their key', () => {
    assert.equal(findingKey(undefined, 'Thin (fine) shafts'), 'thin_shaft_share');
    assert.equal(findingKey(undefined, 'Something new'), null);
    const old = plainFinding({ name: bi('Scalp area covered by hair'), value: bi('31% of the visible field') });
    assert.equal(old.line.en, 'Hair covers about a third of the scalp in this photo.');
  });
});
