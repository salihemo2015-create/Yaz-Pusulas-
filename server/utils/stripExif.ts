export type SupportedImageMime = 'image/jpeg' | 'image/png';

/**
 * Verifies magic bytes of uploaded image buffers (JPEG or PNG) and rejects spoofed extensions.
 */
export function detectImageMime(buffer: Buffer): SupportedImageMime | null {
  if (buffer.length < 12) return null;
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }
  return null;
}

/**
 * Strips EXIF/GPS/camera/text metadata chunks from JPEG and PNG buffers
 * without altering image pixel payloads.
 */
export function stripImageMetadata(buffer: Buffer): { cleanBuffer: Buffer; mimeType: SupportedImageMime; strippedBytes: number } {
  const mimeType = detectImageMime(buffer);
  if (!mimeType) {
    throw new Error('Desteklenmeyen veya bozuk görsel dosyası. Yalnızca JPEG ve PNG yüklenebilir.');
  }

  if (mimeType === 'image/jpeg') {
    const clean = stripJpegMetadata(buffer);
    return {
      cleanBuffer: clean,
      mimeType,
      strippedBytes: Math.max(0, buffer.length - clean.length),
    };
  }

  const clean = stripPngMetadata(buffer);
  return {
    cleanBuffer: clean,
    mimeType,
    strippedBytes: Math.max(0, buffer.length - clean.length),
  };
}

function stripJpegMetadata(buf: Buffer): Buffer {
  const chunks: Buffer[] = [buf.subarray(0, 2)]; // SOI (FF D8)
  let offset = 2;

  while (offset + 1 < buf.length) {
    if (buf[offset] !== 0xff) {
      chunks.push(buf.subarray(offset));
      break;
    }

    // Skip padding 0xFF bytes
    while (offset < buf.length && buf[offset] === 0xff) {
      offset++;
    }
    if (offset >= buf.length) break;

    const marker = buf[offset];
    offset++;

    // Standalone markers (TEM, RST0..RST7, SOI, EOI)
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) {
      chunks.push(Buffer.from([0xff, marker]));
      if (marker === 0xd9) break; // EOI
      continue;
    }

    // SOS (Start of Scan, FF DA) — copy remainder of entropy-coded data
    if (marker === 0xda) {
      chunks.push(Buffer.from([0xff, marker]));
      chunks.push(buf.subarray(offset));
      break;
    }

    if (offset + 2 > buf.length) break;
    const segmentLength = buf.readUInt16BE(offset);
    if (segmentLength < 2 || offset + segmentLength > buf.length) {
      chunks.push(Buffer.from([0xff, marker]));
      chunks.push(buf.subarray(offset));
      break;
    }

    // Strip APP1..APP15 (0xE1..0xEF, includes EXIF/XMP/IPTC) and COM (0xFE)
    // Keep APP0 (JFIF, 0xE0) so standard decoders remain happy
    const shouldStrip = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (!shouldStrip) {
      chunks.push(Buffer.from([0xff, marker]));
      chunks.push(buf.subarray(offset, offset + segmentLength));
    }

    offset += segmentLength;
  }

  return Buffer.concat(chunks);
}

function stripPngMetadata(buf: Buffer): Buffer {
  const chunks: Buffer[] = [buf.subarray(0, 8)]; // PNG signature
  let offset = 8;
  const metadataChunks = new Set(['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME']);

  while (offset + 8 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    const totalChunkLength = 12 + length; // length(4) + type(4) + data(length) + crc(4)

    if (offset + totalChunkLength > buf.length) {
      chunks.push(buf.subarray(offset));
      break;
    }

    if (!metadataChunks.has(type)) {
      chunks.push(buf.subarray(offset, offset + totalChunkLength));
    }

    offset += totalChunkLength;
    if (type === 'IEND') break;
  }

  return Buffer.concat(chunks);
}
