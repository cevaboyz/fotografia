// EXIF reading and formatting. Reading uses exifr; everything else is pure so it can be unit tested.
import exifr from 'exifr';

const MAKES = {
  fujifilm: 'Fujifilm',
  'nikon corporation': 'Nikon',
  nikon: 'Nikon',
  canon: 'Canon',
  sony: 'Sony',
  'olympus corporation': 'Olympus',
  'om digital solutions': 'OM System',
  panasonic: 'Panasonic',
  'leica camera ag': 'Leica',
  'ricoh imaging company, ltd.': 'Ricoh',
  apple: 'Apple',
  google: 'Google',
  samsung: 'Samsung',
};

const clean = (value) => (typeof value === 'string' ? value.replace(/\0/g, '').trim() : value);

/** "FUJIFILM" + "X-T50" -> "Fujifilm X-T50"; avoids "Canon Canon EOS R6". */
export function cameraName(make, model) {
  const mk = clean(make) || '';
  const md = clean(model) || '';
  if (!mk && !md) return undefined;
  const niceMake = MAKES[mk.toLowerCase()] ?? mk;
  if (!md) return niceMake;
  const firstWord = mk.split(/\s+/)[0].toLowerCase();
  // Whole word only: "OM Digital Solutions" + "OM-1" must stay "OM System OM-1".
  if (firstWord && md.toLowerCase().startsWith(`${firstWord} `)) {
    return `${niceMake} ${md.slice(firstWord.length).trim()}`.trim();
  }
  return `${niceMake} ${md}`.trim();
}

/** Drops float noise: 2.8000001 -> "2.8", 8 -> "8". */
export function trimNumber(value, digits = 1) {
  return String(Number(Number(value).toFixed(digits)));
}

export function formatShutter(seconds) {
  const t = Number(seconds);
  if (!Number.isFinite(t) || t <= 0) return undefined;
  if (t >= 1) return `${trimNumber(t)} s`;
  const reciprocal = 1 / t;
  const rounded = Math.round(reciprocal);
  // 1/250 is stored as 0.004: show the fraction photographers expect when it is (almost) exact.
  if (Math.abs(reciprocal - rounded) / reciprocal < 0.03) return `1/${rounded} s`;
  return `${trimNumber(t, 2)} s`;
}

export function formatAperture(fNumber) {
  const n = Number(fNumber);
  return Number.isFinite(n) && n > 0 ? `f/${trimNumber(n)}` : undefined;
}

export function formatFocal(mm) {
  const n = Number(mm);
  return Number.isFinite(n) && n > 0 ? `${trimNumber(n)} mm` : undefined;
}

export function formatIso(iso) {
  const n = Number(Array.isArray(iso) ? iso[0] : iso);
  return Number.isFinite(n) && n > 0 ? `ISO ${Math.round(n)}` : undefined;
}

/** EXIF "2026:10:12 07:41:00" -> "2026-10-12T07:41:00" (camera local time, no zone on purpose). */
export function normalizeTakenAt(value) {
  if (value instanceof Date && !Number.isNaN(value.valueOf())) {
    return value.toISOString().slice(0, 19);
  }
  if (typeof value !== 'string') return undefined;
  const m = value.trim().match(/^(\d{4})[:-](\d{2})[:-](\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (!m) return undefined;
  const [, y, mo, d, h = '00', mi = '00', s = '00'] = m;
  if (y === '0000' || Number(mo) < 1 || Number(mo) > 12 || Number(d) < 1 || Number(d) > 31) return undefined;
  return `${y}-${mo}-${d}T${h}:${mi}:${s}`;
}

const SERIAL_KEYS = ['SerialNumber', 'BodySerialNumber', 'LensSerialNumber', 'InternalSerialNumber', 'CameraSerialNumber'];

function collect(segments, predicate) {
  const found = [];
  for (const segment of Object.values(segments ?? {})) {
    if (!segment || typeof segment !== 'object') continue;
    for (const [key, value] of Object.entries(segment)) {
      if (predicate(key, value)) found.push(key);
    }
  }
  return found;
}

/**
 * Reads the metadata embedded in an image.
 * Returns { exif, hasGps, serialKeys }: `exif` holds raw numeric values in the same
 * shape the sidecar files use, so the two can be merged field by field.
 */
export async function readEmbedded(input) {
  let segments;
  try {
    segments = await exifr.parse(input, {
      tiff: true,
      ifd0: true,
      exif: true,
      gps: true,
      xmp: true,
      iptc: false,
      icc: false,
      mergeOutput: false,
      reviveValues: false,
      translateValues: false,
    });
  } catch {
    segments = undefined; // no metadata at all, or an unreadable block: treated as "nothing embedded"
  }
  if (!segments) return { exif: {}, hasGps: false, serialKeys: [] };

  const ifd0 = segments.ifd0 ?? {};
  const ex = segments.exif ?? {};

  // GPSVersionID alone carries no position; any other GPS* key (EXIF or XMP) does.
  const gpsKeys = collect(segments, (key, value) => /^GPS/i.test(key) && key !== 'GPSVersionID' && value != null && value !== '');
  const serialKeys = collect(segments, (key, value) => SERIAL_KEYS.includes(key) && value != null && String(value).trim() !== '');

  const exif = {
    camera: cameraName(ifd0.Make, ifd0.Model),
    lens: clean(ex.LensModel) || undefined,
    focal_length: Number(ex.FocalLength) || undefined,
    focal_length_35: Number(ex.FocalLengthIn35mmFormat) || undefined,
    aperture: Number(ex.FNumber) || undefined,
    exposure_time: Number(ex.ExposureTime) || undefined,
    iso: Number(Array.isArray(ex.ISO) ? ex.ISO[0] : ex.ISO) || undefined,
    taken_at: normalizeTakenAt(ex.DateTimeOriginal ?? ex.CreateDate ?? ifd0.ModifyDate),
  };
  for (const key of Object.keys(exif)) if (exif[key] === undefined) delete exif[key];
  return { exif, hasGps: gpsKeys.length > 0, serialKeys };
}

/** Turns raw values into the display strings stored in the manifest. */
export function presentExif(raw = {}) {
  const focal = formatFocal(raw.focal_length);
  const focal35 = formatFocal(raw.focal_length_35);
  const out = {
    camera: raw.camera,
    lens: raw.lens,
    focal,
    // Only worth showing when it differs from the real focal length (i.e. not full frame).
    focal35: focal35 && focal35 !== focal ? focal35 : undefined,
    aperture: formatAperture(raw.aperture),
    shutter: formatShutter(raw.exposure_time),
    iso: formatIso(raw.iso),
    filmSimulation: raw.film_simulation,
  };
  for (const key of Object.keys(out)) if (out[key] === undefined || out[key] === '') delete out[key];
  return out;
}
