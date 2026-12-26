import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { chooseScope, mmForZoom, zoomForMm } from '@/lib/hair/scope-scale';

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
  it('gives a width only for the numbers in the maker’s table', () => {
    assert.equal(mmForZoom(50), 8);
    assert.equal(mmForZoom(200), 2);
    assert.equal(mmForZoom(0), null);
    assert.equal(mmForZoom(35), null);
    assert.equal(zoomForMm(8), 50);
    assert.equal(zoomForMm(7.4), null);
  });
});
