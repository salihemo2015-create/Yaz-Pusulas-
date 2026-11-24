import test from 'node:test';
import assert from 'node:assert/strict';
import { detectImageMime, stripImageMetadata } from './stripExif';

test('stripImageMetadata strips JPEG APP1 EXIF segment while keeping JFIF and SOS', () => {
  const soi = Buffer.from([0xff, 0xd8]);
  const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x06, 0x4a, 0x46, 0x49, 0x46]);
  // Simulated EXIF GPS payload in APP1
  const exifPayload = Buffer.from('Exif\0\0GPS_LAT_41_0082_LON_28_9784', 'ascii');
  const app1Header = Buffer.alloc(4);
  app1Header[0] = 0xff;
  app1Header[1] = 0xe1;
  app1Header.writeUInt16BE(exifPayload.length + 2, 2);
  const sos = Buffer.from([0xff, 0xda, 0x00, 0x04, 0x01, 0x02, 0xff, 0xd9]);

  const rawJpeg = Buffer.concat([soi, app0, app1Header, exifPayload, sos]);
  assert.equal(detectImageMime(rawJpeg), 'image/jpeg');

  const { cleanBuffer, strippedBytes, mimeType } = stripImageMetadata(rawJpeg);
  assert.equal(mimeType, 'image/jpeg');
  assert.ok(strippedBytes > 0);
  assert.equal(cleanBuffer.includes(Buffer.from('GPS_LAT')), false);
  assert.equal(cleanBuffer.includes(Buffer.from('JFIF')), true);
});

test('stripImageMetadata strips PNG eXIf and tEXt chunks', () => {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.from([0x00, 0x00, 0x00, 0x01, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x00, 0x00]);
  const textData = Buffer.from('Location\0Istanbul', 'ascii');
  const textChunk = Buffer.concat([
    Buffer.from([0x00, 0x00, 0x00, textData.length]),
    Buffer.from('tEXt', 'ascii'),
    textData,
    Buffer.from([0x00, 0x00, 0x00, 0x00]),
  ]);
  const iend = Buffer.from([0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);

  const rawPng = Buffer.concat([sig, ihdr, textChunk, iend]);
  const { cleanBuffer, strippedBytes, mimeType } = stripImageMetadata(rawPng);
  assert.equal(mimeType, 'image/png');
  assert.equal(strippedBytes, textChunk.length);
  assert.equal(cleanBuffer.includes(Buffer.from('Istanbul')), false);
});

test('stripImageMetadata rejects non-image payloads', () => {
  assert.throws(() => stripImageMetadata(Buffer.from('<html>not an image</html>')));
});
