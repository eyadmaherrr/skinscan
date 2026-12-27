import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { chooseScope, mmForZoom, typedNumber, zoomForMm, ZOOM_MAX, ZOOM_MIN } from '@/lib/hair/scope-scale';

const cam = (deviceId: string, label: string) => ({ deviceId, label });
const laptop = cam('l', 'Integrated Camera (30c9:00ad)');
const ir = cam('i', 'Integrated IR Camera');
const old = cam('o', 'HD camera (05e3:f12a)');
const dino = cam('d', 'Dino-Lite Basic (a168:09a9)');

describe('microscope choice', () => {
  it('opens the Dino-Lite when it is plugged in, even if the old scope was used last', () => {
    assert.equal(chooseScope([laptop, ir, old, dino], 'o'), dino);
    assert.equal(chooseScope([laptop, dino], null), dino);
  });
  it('without it, opens the last one used, else any camera that is not the computer’s own', () => {
    assert.equal(chooseScope([laptop, old], 'l'), laptop);
    assert.equal(chooseScope([laptop, ir, old], null), old);
    assert.equal(chooseScope([laptop, ir], null), undefined);
  });
});

describe('microscope scale', () => {
  it('matches the maker’s table to its whole millimetres', () => {
    for (const [zoom, mm] of [[20, 20], [30, 13], [40, 10], [50, 8], [200, 2]]) assert.equal(Math.round(mmForZoom(zoom)!), mm);
  });
  it('takes any number on the dial, and finds it again from the saved width', () => {
    for (let z = ZOOM_MIN; z <= ZOOM_MAX; z++) assert.equal(zoomForMm(mmForZoom(z)), z);
    assert.equal(mmForZoom(45), 8.889);
  });
  it('refuses numbers the dial cannot show', () => {
    assert.equal(mmForZoom(0), null);
    assert.equal(mmForZoom(5), null);
    assert.equal(mmForZoom(2000), null);
    assert.equal(mmForZoom(null), null);
    assert.equal(zoomForMm(7.4), null);
    assert.equal(zoomForMm(null), null);
  });
  it('reads what people type', () => {
    assert.equal(typedNumber('45'), 45);
    assert.equal(typedNumber(' 45× '), 45);
    assert.equal(typedNumber('٤٥'), 45);
    assert.equal(typedNumber('7,5'), 7.5);
    assert.equal(typedNumber('abc'), null);
    assert.equal(typedNumber(''), null);
  });
});
