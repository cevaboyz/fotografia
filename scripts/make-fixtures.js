// Generates the synthetic photos used by the tests (no real picture is needed, and
// nothing with a licence ends up in tests/). Deterministic: same files on every run.
//   tests/fixtures/originals/  "camera" files with EXIF, one of them with GPS
//   tests/fixtures/photos/     the same files after ingest, with texts filled in
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';
import YAML from 'yaml';
import { ROOT } from './lib/config.js';
import { readEmbedded } from './lib/exif.js';

export const FIXTURES = path.join(ROOT, 'tests', 'fixtures');

const SHOTS = [
  {
    id: 'alba-in-quota',
    w: 3000,
    h: 2000,
    colors: ['#ff2e88', '#060914'],
    date: '2026:10:12 07:41:00',
    focal: 23,
    f: 8,
    t: '1/250',
    iso: 125,
    tags: ['montagna', 'alba'],
    featured: true,
    gps: true,
  },
  {
    id: 'lago-verticale',
    w: 1600,
    h: 2400,
    colors: ['#00ffa3', '#0b1022'],
    date: '2025:06:03 19:02:10',
    focal: 50,
    f: 5.6,
    t: '1/60',
    iso: 400,
    tags: ['lago'],
  },
  {
    id: 'cresta-panoramica',
    w: 3000,
    h: 1000,
    colors: ['#2e3470', '#e6fff6'],
    date: '2024:02:18 16:20:00',
    focal: 16,
    f: 11,
    t: '2/1',
    iso: 125,
    tags: ['montagna'],
  },
  {
    id: 'bosco-quadrato',
    w: 2000,
    h: 2000,
    colors: ['#0b7a3d', '#f3f0e7'],
    date: '2026:04:22 11:05:30',
    focal: 33,
    f: 2.8,
    t: '1/1000',
    iso: 250,
    tags: ['bosco'],
  },
  {
    id: 'nebbia-a-valle',
    w: 2400,
    h: 1600,
    colors: ['#9db4ad', '#060914'],
    date: '2023:11:05 08:15:00',
    focal: 35,
    f: 4,
    t: '1/125',
    iso: 800,
    tags: ['montagna', 'nebbia'],
  },
];

function gradient(w, h, [from, to], label) {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
      <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs>
      <rect width="100%" height="100%" fill="url(#g)"/>
      <circle cx="${w * 0.7}" cy="${h * 0.35}" r="${Math.min(w, h) * 0.18}" fill="#ffffff" fill-opacity="0.25"/>
      <path d="M0 ${h} L${w * 0.3} ${h * 0.45} L${w * 0.55} ${h * 0.8} L${w * 0.8} ${h * 0.5} L${w} ${h} Z" fill="#000000" fill-opacity="0.35"/>
      <text x="${w * 0.05}" y="${h * 0.12}" font-family="monospace" font-size="${Math.min(w, h) * 0.05}" fill="#ffffff">${label}</text>
    </svg>`,
  );
}

/** Makes the photographs in a folder, which is emptied first: tests that run side by side need one each. */
export async function makeFixtures(folder = FIXTURES) {
  const originals = path.join(folder, 'originals');
  const photos = path.join(folder, 'photos');
  await rm(folder, { recursive: true, force: true });
  await mkdir(originals, { recursive: true });
  await mkdir(photos, { recursive: true });

  for (const shot of SHOTS) {
    const exif = {
      IFD0: { Make: 'FUJIFILM', Model: 'X-T50' },
      IFD2: {
        DateTimeOriginal: shot.date,
        ExposureTime: shot.t,
        FNumber: `${Math.round(shot.f * 10)}/10`,
        ISOSpeedRatings: String(shot.iso),
        FocalLength: `${shot.focal}/1`,
        FocalLengthIn35mmFilm: String(Math.round(shot.focal * 1.5)),
        LensModel: 'XF16-50mmF2.8-4.8 R LM WR',
        BodySerialNumber: 'TEST0000',
      },
    };
    // One original carries a position, to prove that ingest and validation deal with it.
    if (shot.gps) {
      exif.IFD3 = { GPSLatitudeRef: 'N', GPSLatitude: '45/1 48/1 0/1', GPSLongitudeRef: 'E', GPSLongitude: '9/1 48/1 0/1' };
    }
    const original = path.join(originals, `${shot.id}.jpg`);
    await sharp(gradient(shot.w, shot.h, shot.colors, shot.id))
      .jpeg({ quality: 88 })
      .withExif(exif)
      .toFile(original);

    // Same steps as scripts/ingest.js: pixels only in the image, shooting data in the sidecar.
    const { exif: read } = await readEmbedded(original);
    await sharp(original)
      .rotate()
      .jpeg({ quality: 88 })
      .toFile(path.join(photos, `${shot.id}.jpg`));
    const title = shot.id.replaceAll('-', ' ');
    const sidecar = {
      title: { it: title[0].toUpperCase() + title.slice(1), en: shot.featured ? 'Sunrise up high' : '' },
      alt: { it: `Immagine di prova: ${title}` },
      caption: { it: shot.featured ? 'Didascalia di prova con <b>caratteri</b> speciali & "virgolette".' : '' },
      location: shot.featured ? 'Valle di prova' : '',
      tags: shot.tags,
      featured: Boolean(shot.featured),
      exif: { ...read, film_simulation: shot.featured ? 'Classic Chrome' : '' },
    };
    await writeFile(path.join(photos, `${shot.id}.yml`), YAML.stringify(sidecar));
  }
  return { originals, photos, shots: SHOTS };
}

// Run only when called directly, not when imported by a test (pathToFileURL keeps this true on Windows too).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { shots } = await makeFixtures();
  console.log(`fixture ${shots.length} foto sintetiche in tests/fixtures/`);
}
