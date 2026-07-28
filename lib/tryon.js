// Virtual try-on engine.
//
// Two modes, chosen automatically at request time:
//   - "live": a real FASHN_API_KEY is present -> call the real FASHN API.
//   - "mock": no key -> composite the garment onto the person locally so the
//             whole product works end-to-end with zero setup. Swap in a key
//             later (see .env.example) and it upgrades to photoreal AI with no
//             frontend changes.
//
// The FASHN contract is documented at https://docs.fashn.ai/api-reference.
import sharp from 'sharp';

const PLACEHOLDER_HINTS = ['', 'your_api_key', 'your-api-key', 'changeme', 'paste'];

function isTruthy(v) {
  return /^(1|true|yes|on)$/i.test(String(v || '').trim());
}

/**
 * Which engine would a request use right now?
 *   - "live" when a real FASHN key is set AND the live kill-switch is off.
 *   - "mock" otherwise.
 * TRYON_DISABLE_LIVE=true is a hard kill-switch that forces mock even with a
 * valid key — useful to instantly stop spending credits without redeploying.
 */
export function currentMode() {
  if (isTruthy(process.env.TRYON_DISABLE_LIVE)) return 'mock';
  const key = (process.env.FASHN_API_KEY || '').trim();
  if (!key || PLACEHOLDER_HINTS.includes(key.toLowerCase())) return 'mock';
  return 'live';
}

/**
 * Run a try-on.
 * @param {Buffer} personBuf  Photo of the person.
 * @param {Buffer} garmentBuf Photo/graphic of the garment.
 * @param {{forceMock?: boolean}} [opts]  Force the local mock (used when a
 *        credit guard blocks the live call but we still want to return a result).
 * @returns {Promise<{ mode: string, dataUrl: string }>}
 */
export async function runTryOn(personBuf, garmentBuf, opts = {}) {
  if (!opts.forceMock && currentMode() === 'live') {
    const dataUrl = await runFashn(personBuf, garmentBuf);
    return { mode: 'live', dataUrl };
  }
  const dataUrl = await runMockComposite(personBuf, garmentBuf);
  return { mode: 'mock', dataUrl };
}

/**
 * Fetch the remaining FASHN credit balance.
 * @returns {Promise<{total:number, subscription:number, on_demand:number}|null>}
 *          null if not in live mode or the call fails.
 * Docs: https://docs.fashn.ai/utility-endpoints/credits
 */
export async function getCredits() {
  const key = (process.env.FASHN_API_KEY || '').trim();
  if (!key || PLACEHOLDER_HINTS.includes(key.toLowerCase())) return null;
  const base = (process.env.FASHN_API_BASE || 'https://api.fashn.ai/v1').replace(/\/$/, '');
  try {
    const res = await fetch(`${base}/credits`, {
      headers: { Authorization: `Bearer ${key}` },
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.credits ?? null;
  } catch {
    return null;
  }
}

// --------------------------------------------------------------------------
// LIVE: FASHN API
// --------------------------------------------------------------------------
async function runFashn(personBuf, garmentBuf) {
  const base = (process.env.FASHN_API_BASE || 'https://api.fashn.ai/v1').replace(/\/$/, '');
  const model = process.env.FASHN_MODEL_NAME || 'tryon-v1.6';
  const key = process.env.FASHN_API_KEY.trim();

  const submit = await fetch(`${base}/run`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({
      model_name: model,
      inputs: {
        model_image: bufToDataUri(personBuf),
        garment_image: bufToDataUri(garmentBuf),
        return_base64: true,
      },
    }),
  });

  if (!submit.ok) {
    throw new Error(`FASHN run failed (${submit.status}): ${await safeText(submit)}`);
  }
  const { id, error: submitError } = await submit.json();
  if (submitError) throw new Error(`FASHN run error: ${JSON.stringify(submitError)}`);
  if (!id) throw new Error('FASHN run returned no prediction id');

  // Poll for the result. FASHN try-ons typically finish in ~5-8s.
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    await sleep(1500);
    const statusRes = await fetch(`${base}/status/${id}`, {
      headers: { Authorization: `Bearer ${key}` },
    });
    if (!statusRes.ok) continue;
    const data = await statusRes.json();
    if (data.status === 'completed') {
      const out = Array.isArray(data.output) ? data.output[0] : data.output;
      if (!out) throw new Error('FASHN completed but returned no image');
      // With return_base64 the output is already a data URI.
      return out.startsWith('data:') ? out : out;
    }
    if (data.status === 'failed') {
      throw new Error(`FASHN prediction failed: ${JSON.stringify(data.error)}`);
    }
  }
  throw new Error('FASHN prediction timed out');
}

// --------------------------------------------------------------------------
// MOCK: local composite so the app is fully usable without any API key.
// --------------------------------------------------------------------------
async function runMockComposite(personBuf, garmentBuf) {
  // Normalize the person photo to a sane working size.
  const person = sharp(personBuf).rotate(); // respect EXIF orientation
  const meta = await person.metadata();
  const maxW = 900;
  const width = Math.min(meta.width || maxW, maxW);
  const personPng = await person.resize({ width }).png().toBuffer();
  const personMeta = await sharp(personPng).metadata();
  const W = personMeta.width;
  const H = personMeta.height;

  // Scale the garment to roughly cover the torso and float it over the chest.
  const garmentWidth = Math.round(W * 0.62);
  const garment = await sharp(garmentBuf)
    .resize({ width: garmentWidth, withoutEnlargement: false })
    .png()
    .toBuffer();
  const garmentMeta = await sharp(garment).metadata();

  const left = Math.round((W - garmentMeta.width) / 2);
  const top = Math.round(H * 0.26);

  // A soft "as if!" watermark badge so mock results are clearly labeled.
  const badge = Buffer.from(
    `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
       <g font-family="Georgia, serif" opacity="0.9">
         <rect x="${W - 168}" y="${H - 52}" rx="14" width="152" height="34" fill="#f6c1d6"/>
         <text x="${W - 92}" y="${H - 29}" text-anchor="middle" font-size="18"
               font-style="italic" fill="#7a2148">preview ✨</text>
       </g>
     </svg>`
  );

  const composed = await sharp(personPng)
    .composite([
      { input: garment, left: Math.max(0, left), top: Math.max(0, top), blend: 'over' },
      { input: badge, left: 0, top: 0, blend: 'over' },
    ])
    .jpeg({ quality: 90 })
    .toBuffer();

  return `data:image/jpeg;base64,${composed.toString('base64')}`;
}

// --------------------------------------------------------------------------
// helpers
// --------------------------------------------------------------------------
function bufToDataUri(buf) {
  // Best-effort content type sniff; FASHN accepts png/jpeg/webp data URIs.
  const sig = buf.subarray(0, 4).toString('hex');
  let mime = 'image/jpeg';
  if (sig.startsWith('89504e47')) mime = 'image/png';
  else if (sig.startsWith('52494646')) mime = 'image/webp';
  return `data:${mime};base64,${buf.toString('base64')}`;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function safeText(res) {
  try {
    return await res.text();
  } catch {
    return '<no body>';
  }
}
