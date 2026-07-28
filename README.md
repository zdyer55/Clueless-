# 💛 Cher's Closet — Virtual Try-On

A [*Clueless*](https://en.wikipedia.org/wiki/Clueless_(film))-inspired virtual dressing room.
Upload your photo, raid the closet (or upload a garment of your own), and see the look on **you** —
just like Cher's computerized wardrobe.

![Cher's Closet screenshot](docs/screenshot.png)

## ✨ What it does

1. **Upload your photo** — a clear head-to-hip shot works best.
2. **Pick an outfit** — choose from the built-in closet (the iconic yellow plaid included) or upload your own garment photo.
3. **Hit "As if! Try it on"** — get an image of you wearing the look, which you can save.

## 🧪 Demo mode vs. ✨ Live AI mode

The app works **out of the box with zero setup** using a built-in *mock* try-on engine
that composites the garment onto your photo locally. Great for demos and development.

To upgrade to **photorealistic AI try-on**, add an API key from a provider and restart —
no code changes needed. The app auto-detects the key and switches modes, and a banner in
the UI shows which mode is active.

### Enabling real AI try-on

This project integrates with [**FASHN**](https://fashn.ai/products/api) — a developer-focused
virtual try-on API (~$0.04–0.075/image, results in ~5–8s).

1. Sign up at [app.fashn.ai](https://app.fashn.ai/) and create an **API key**.
2. Copy the env template and paste your key:
   ```bash
   cp .env.example .env
   # edit .env and set FASHN_API_KEY=fa-...
   ```
3. Restart the server. The banner should now read **"Live AI try-on is ON"**.

> The integration is isolated in [`lib/tryon.js`](lib/tryon.js). Swapping in a different
> provider (Kling, fal.ai, Perfect Corp, etc.) means editing only that one file — the
> frontend and API contract stay the same.

## 🚀 Running locally

```bash
npm install
npm start          # -> http://localhost:3000
```

Change the port with `PORT=4000 npm start`.

Run the tests (mock engine + credit guard):

```bash
npm test
```

## ☁️ Deploying to Render

This repo ships a [`render.yaml`](render.yaml) blueprint.

1. Push to GitHub (already done if you're reading this on a branch).
2. In Render: **New +** → **Blueprint** → pick this repo. Render reads
   `render.yaml` and creates the web service (build `npm install`, start
   `npm start`, health check `/healthz`).
3. Open the service's **Environment** tab and set **`FASHN_API_KEY`** to your
   real key. Until you do, the site runs safely in demo/mock mode.
4. (Optional) Tune the credit-guard env vars in the same tab — see below.

> This is a long-running Express server (native `sharp` + 5–8s result polling),
> so it belongs on an always-on host like Render — **not** serverless. The
> in-memory guard counters assume a single instance; if you scale to multiple
> instances, move the counters to a shared store (e.g. Redis).
>
> Render's **free** plan cold-starts after inactivity (state resets on wake,
> which just means the daily counter resets early — harmless). Use the
> **starter** plan for an always-on instance.

## 🛡️ Credit guard — don't blow your FASHN budget

Every **live** (credit-spending) try-on passes through a guard
([`lib/guard.js`](lib/guard.js)) before any API call. Layers, in order:

| Env var | Default | What it does |
| --- | --- | --- |
| `TRYON_DISABLE_LIVE` | `false` | **Kill switch** — `true` forces demo mode, stopping all spend without a redeploy. |
| `MAX_CONCURRENT_TRYONS` | `2` | Caps simultaneous live generations. |
| `MAX_TRYONS_PER_DAY` | `50` | Global cap per UTC day across all visitors. |
| `MAX_TRYONS_PER_IP_PER_HOUR` | `8` | Stops one visitor draining the budget. |
| `MIN_CREDITS_RESERVE` | `3` | Checks `GET /v1/credits` and stops before the balance dips below this. |
| `GUARD_FALLBACK_TO_MOCK` | `true` | On a limit hit: `true` = quietly show the demo preview; `false` = HTTP 429. |

When a limit trips with fallback on, the user still gets a result (the local
mock) plus a short notice explaining why — the site never hard-fails. The live
banner also shows **remaining-today** and your **live credit balance**, and
failed API calls refund the day's counter so a provider hiccup doesn't eat your
quota.

## 🏗️ How it's built

```
server.js            Express server: static hosting + /api/tryon + /api/config
lib/tryon.js         Try-on engine — real FASHN call OR local mock composite; credits check
lib/guard.js         Credit guard — caps, rate limits, low-balance floor, kill switch
lib/env.js           Zero-dependency .env loader
public/              Frontend (vanilla JS, no build step)
  index.html
  styles.css
  app.js
  closet/*.svg       Preset garments shown in the closet rail
test/smoke.test.js   Verifies the mock engine returns a valid image
test/guard.test.js   Verifies the credit-guard caps, resets, and refunds
render.yaml          Render deploy blueprint
```

- **No build step, no framework** on the frontend — just HTML/CSS/JS.
- **Your photos are never written to disk** — uploads are held in memory and discarded
  after the response.
- `POST /api/tryon` accepts multipart with a `person` image plus either a `garment` image
  or a `garmentPreset` closet filename, and returns `{ image: <data-url>, mode }`.

## 🔒 Privacy

In demo mode everything happens on your own server. In live mode, your photo and the chosen
garment are sent to the configured provider (FASHN) to generate the result — review their
terms before using real user photos in production.

## 📋 Notes

This is a starter/reference implementation. Before production you'd likely want: user auth,
rate limiting, a persistence layer if you want to save looks, and a review of the provider's
usage terms and content policies.

---
Made with 💛 and a scrunchie.
