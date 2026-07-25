import express from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from './lib/env.js';
import { runTryOn, currentMode } from './lib/tryon.js';

loadEnv();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3000;

// Uploads live in memory; we never persist user photos to disk.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 12 * 1024 * 1024 }, // 12MB per image
});

app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Preset "closet" garments shipped with the app.
const closetDir = path.join(__dirname, 'public', 'closet');

// Report which try-on mode is active so the UI can show a banner.
app.get('/api/config', (_req, res) => {
  res.json({
    mode: currentMode(),
    provider: 'FASHN',
    providerUrl: 'https://fashn.ai/products/api',
  });
});

app.post(
  '/api/tryon',
  upload.fields([
    { name: 'person', maxCount: 1 },
    { name: 'garment', maxCount: 1 },
  ]),
  async (req, res) => {
    try {
      const personFile = req.files?.person?.[0];
      if (!personFile) {
        return res.status(400).json({ error: 'Please upload a photo of yourself.' });
      }

      let garmentBuf = req.files?.garment?.[0]?.buffer;

      // If no garment was uploaded, allow choosing a preset from the closet.
      if (!garmentBuf && req.body.garmentPreset) {
        const safe = path.basename(String(req.body.garmentPreset));
        const presetPath = path.join(closetDir, safe);
        if (!presetPath.startsWith(closetDir) || !fs.existsSync(presetPath)) {
          return res.status(400).json({ error: 'Unknown closet item.' });
        }
        garmentBuf = fs.readFileSync(presetPath);
      }

      if (!garmentBuf) {
        return res
          .status(400)
          .json({ error: 'Pick an outfit — upload one or choose from the closet.' });
      }

      const result = await runTryOn(personFile.buffer, garmentBuf);
      res.json({ image: result.dataUrl, mode: result.mode });
    } catch (err) {
      console.error('[tryon] error:', err);
      res.status(502).json({
        error:
          'The try-on engine had a moment. ' +
          (currentMode() === 'live'
            ? 'Check your FASHN_API_KEY and try again.'
            : 'Try a different photo.'),
        detail: String(err.message || err),
      });
    }
  }
);

app.get('/healthz', (_req, res) => res.json({ ok: true, mode: currentMode() }));

app.listen(PORT, () => {
  console.log(`\n  💛 Clueless Virtual Closet running at http://localhost:${PORT}`);
  console.log(`     Try-on mode: ${currentMode().toUpperCase()}` +
    (currentMode() === 'mock' ? '  (add a FASHN_API_KEY in .env for real AI try-on)\n' : '\n'));
});
