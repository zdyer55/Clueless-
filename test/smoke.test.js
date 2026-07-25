// Minimal smoke test — no test framework required.
// Verifies the mock try-on engine produces a valid image from two buffers.
import assert from 'node:assert';
import sharp from 'sharp';
import { runTryOn, currentMode } from '../lib/tryon.js';

async function main() {
  // A plain person photo (solid) and a garment graphic (solid), generated inline.
  const person = await sharp({
    create: { width: 400, height: 600, channels: 3, background: '#d8c4b0' },
  }).jpeg().toBuffer();

  const garment = await sharp({
    create: { width: 300, height: 300, channels: 4, background: '#e63950' },
  }).png().toBuffer();

  assert.strictEqual(currentMode(), 'mock', 'expected mock mode with no API key');

  const { mode, dataUrl } = await runTryOn(person, garment);
  assert.strictEqual(mode, 'mock');
  assert.ok(dataUrl.startsWith('data:image/'), 'result should be a data URL');

  // Decode and confirm it is a real, non-trivial image.
  const b64 = dataUrl.split(',')[1];
  const out = Buffer.from(b64, 'base64');
  const meta = await sharp(out).metadata();
  assert.ok(meta.width > 0 && meta.height > 0, 'result should decode to an image');
  assert.ok(out.length > 1000, 'result should be a non-trivial image');

  console.log(`✓ mock try-on produced a ${meta.width}x${meta.height} image (${out.length} bytes)`);
  console.log('All smoke tests passed.');
}

main().catch((err) => {
  console.error('✗ smoke test failed:', err);
  process.exit(1);
});
