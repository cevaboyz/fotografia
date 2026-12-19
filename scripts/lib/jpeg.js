// Structural check for source JPEGs: a committed photo may contain image data and nothing else.
// sharp only reports EXIF, XMP and IPTC; this walk also catches comments, embedded previews,
// MPF indexes, C2PA manifests, colour profiles and bytes appended after the image.

const SOI = 0xd8;
const EOI = 0xd9;
const SOS = 0xda;
// Tables and frame headers a baseline or progressive JPEG needs.
const NEEDED = new Set([0xdb, 0xc4, 0xc0, 0xc1, 0xc2, 0xdd]);

const ascii = (buffer, start, length) => buffer.subarray(start, start + length).toString('latin1');

function segmentProblem(marker, payload) {
  if (NEEDED.has(marker)) return null;
  if (marker === 0xe0) {
    // Plain JFIF header is fine as long as it carries no thumbnail.
    if (ascii(payload, 0, 5) === 'JFIF\0' && payload.length >= 14 && payload[12] === 0 && payload[13] === 0) return null;
    return 'un blocco APP0 con miniatura incorporata';
  }
  // Colour-transform flag written by some encoders: two bytes of settings, no personal data.
  if (marker === 0xee && ascii(payload, 0, 5) === 'Adobe' && payload.length <= 12) return null;
  if (marker === 0xfe) return 'un commento testuale';
  if (marker === 0xe1) return 'un blocco EXIF o XMP';
  if (marker === 0xe2) return ascii(payload, 0, 11) === 'ICC_PROFILE' ? 'un profilo colore incorporato' : 'un blocco APP2 (MPF o simili)';
  if (marker === 0xed) return 'un blocco Photoshop/IPTC';
  if (marker >= 0xe0 && marker <= 0xef) return `un blocco applicativo APP${marker - 0xe0}`;
  return `un segmento non previsto (0x${marker.toString(16)})`;
}

/** Returns a list of human-readable problems; empty when the file is image data only. */
export function jpegExtras(buffer) {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== SOI) return ['non è un file JPEG valido'];
  const problems = new Set();
  let offset = 2;
  while (offset < buffer.length) {
    if (buffer[offset] !== 0xff) return [...problems, 'struttura JPEG non valida'];
    // Fill bytes: any number of 0xFF may precede a marker.
    while (buffer[offset + 1] === 0xff) offset += 1;
    const marker = buffer[offset + 1];
    offset += 2;
    if (marker === EOI) {
      if (offset !== buffer.length)
        problems.add(`${buffer.length - offset} byte di dati dopo la fine dell'immagine (spesso un'anteprima incorporata)`);
      return [...problems];
    }
    if (offset + 2 > buffer.length) break;
    const length = buffer.readUInt16BE(offset);
    if (length < 2 || offset + length > buffer.length) return [...problems, 'struttura JPEG non valida'];
    if (marker === SOS) {
      // Skip the scan header, then the entropy-coded data up to the next real marker
      // (0xFF00 is an escaped data byte, 0xFFD0-D7 are restart markers inside the scan).
      offset += length;
      while (offset < buffer.length - 1) {
        if (
          buffer[offset] === 0xff &&
          buffer[offset + 1] !== 0x00 &&
          !(buffer[offset + 1] >= 0xd0 && buffer[offset + 1] <= 0xd7) &&
          buffer[offset + 1] !== 0xff
        )
          break;
        offset += 1;
      }
      continue;
    }
    const problem = segmentProblem(marker, buffer.subarray(offset + 2, offset + length));
    if (problem) problems.add(problem);
    offset += length;
  }
  return [...problems, "il file è troncato (manca la fine dell'immagine)"];
}
