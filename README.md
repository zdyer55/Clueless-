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

Run the smoke test:

```bash
npm test
```

## 🏗️ How it's built

```
server.js            Express server: static hosting + /api/tryon + /api/config
lib/tryon.js         Try-on engine — real FASHN call OR local mock composite
lib/env.js           Zero-dependency .env loader
public/              Frontend (vanilla JS, no build step)
  index.html
  styles.css
  app.js
  closet/*.svg       Preset garments shown in the closet rail
test/smoke.test.js   Verifies the mock engine returns a valid image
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
