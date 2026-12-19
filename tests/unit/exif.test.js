import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  cameraName,
  formatAperture,
  formatFocal,
  formatIso,
  formatShutter,
  normalizeTakenAt,
  presentExif,
} from '../../scripts/lib/exif.js';

test('cameraName tidies the maker and avoids repeating it', () => {
  assert.equal(cameraName('FUJIFILM', 'X-T50'), 'Fujifilm X-T50');
  assert.equal(cameraName('Canon', 'Canon EOS R6'), 'Canon EOS R6');
  assert.equal(cameraName('NIKON CORPORATION', 'NIKON Z 6'), 'Nikon Z 6');
  assert.equal(cameraName('Acme\0', ' Model 1 '), 'Acme Model 1');
  assert.equal(cameraName('OM Digital Solutions', 'OM-1'), 'OM System OM-1');
  assert.equal(cameraName(undefined, undefined), undefined);
});

test('formatShutter shows fractions photographers expect', () => {
  assert.equal(formatShutter(0.004), '1/250 s');
  assert.equal(formatShutter(1 / 60), '1/60 s');
  assert.equal(formatShutter(0.5), '1/2 s');
  assert.equal(formatShutter(0.6), '0.6 s');
  assert.equal(formatShutter(2), '2 s');
  assert.equal(formatShutter(2.5), '2.5 s');
  assert.equal(formatShutter(0), undefined);
  assert.equal(formatShutter('abc'), undefined);
});

test('aperture, focal length and ISO drop float noise', () => {
  assert.equal(formatAperture(2.8000001), 'f/2.8');
  assert.equal(formatAperture(8), 'f/8');
  assert.equal(formatFocal(23), '23 mm');
  assert.equal(formatFocal(18.5), '18.5 mm');
  assert.equal(formatIso(125), 'ISO 125');
  assert.equal(formatIso([400, 400]), 'ISO 400');
  assert.equal(formatIso(undefined), undefined);
});

test('normalizeTakenAt accepts EXIF and ISO forms and rejects junk', () => {
  assert.equal(normalizeTakenAt('2026:10:12 07:41:00'), '2026-10-12T07:41:00');
  assert.equal(normalizeTakenAt('2026-10-12T07:41:00'), '2026-10-12T07:41:00');
  assert.equal(normalizeTakenAt('2026-10-12'), '2026-10-12T00:00:00');
  assert.equal(normalizeTakenAt('0000:00:00 00:00:00'), undefined);
  assert.equal(normalizeTakenAt('ieri'), undefined);
  assert.equal(normalizeTakenAt(42), undefined);
});

test('presentExif hides the 35 mm equivalent when it adds nothing', () => {
  assert.deepEqual(
    presentExif({
      camera: 'Fujifilm X-T50',
      focal_length: 23,
      focal_length_35: 35,
      aperture: 8,
      exposure_time: 0.004,
      iso: 125,
      film_simulation: '',
    }),
    {
      camera: 'Fujifilm X-T50',
      focal: '23 mm',
      focal35: '35 mm',
      aperture: 'f/8',
      shutter: '1/250 s',
      iso: 'ISO 125',
    },
  );
  assert.equal(presentExif({ focal_length: 35, focal_length_35: 35 }).focal35, undefined);
  assert.deepEqual(presentExif(), {});
});
