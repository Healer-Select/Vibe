# Vibe: Touch Across Distance 📳

Send real vibrations, heartbeats, drawings, breathing, games and disappearing encrypted
messages to the person you love, in real time. It's an installable web app (PWA) for Android and iOS.

## What's inside

| Part | What it does |
| --- | --- |
| React + Vite + Tailwind | The app (built into `dist/`) |
| Ably | Real-time delivery between paired phones |
| `api/ably-token.js` | Vercel function that hands out short-lived Ably tokens, so your Ably key never reaches the browser |
| Firebase Cloud Messaging | Push token for notifications (`src/firebase.ts`, `public/sw.js`) |
| `public/sw.js` | Offline shell, notifications, picks up each new deploy automatically |

## Deploy to Vercel (about 5 minutes)

1. **Get a fresh Ably key.** The old key was hardcoded in the app, so anyone could see it.
   In the Ably dashboard, open your app and go to **API Keys**. Create a new key with Publish, Subscribe and Presence,
   then **revoke the old key** (`cEcwGg.Pi_Jyw…`).
2. **Put the code on GitHub** (recommended) or use the Vercel CLI:
   - GitHub: create a repo, upload the contents of this folder (not `node_modules`/`dist`),
     then in Vercel choose **Add New → Project → Import** that repo.
   - CLI: `npm i -g vercel` and then run `vercel` in this folder.
3. **Framework preset:** Vite (auto-detected). Build command `npm run build`, output `dist`.
4. **Environment variables** (Project → Settings → Environment Variables):
   - `ABLY_API_KEY` = your new Ably key. **No `VITE_` prefix.** Anything starting with `VITE_` is
     visible to every visitor.
   - Firebase needs nothing: your web config and VAPID key are already the defaults in `src/firebase.ts`
     (Firebase web config is public by design). To use another Firebase project, set the `VITE_FIREBASE_*`
     variables listed in `.env.example`.
5. **Deploy.** Open the URL on your phone (Vercel gives you HTTPS automatically, which vibration and install need).

## Install on a phone
- **Android (Chrome):** menu → **Install app**.
- **iPhone (Safari):** Share → **Add to Home Screen**. Notifications on iOS only work from the installed app (iOS 16.4+).

## Using it
1. Each person opens the app, enters a name and gets a **connection key**.
2. **Both** people add each other's key (Connect Souls → their key + their name).
3. Tap a contact. Tap the heart to send taps, hold it for a long buzz, or record your own rhythm in the side slots.
   The buttons along the bottom open Heartbeat, Draw, Tic Tac Toe, Telepathy and Breathe. The bubble opens chat,
   which is end-to-end encrypted and disappears after 5 minutes.

> Vibration needs Android. iPhones don't allow websites to vibrate, so the screen gives a visual shake instead.

## Local development
```bash
npm install
cp .env.example .env.local   # then set VITE_ABLY_KEY=<a dev key> in .env.local
npm run dev                  # http://localhost:3000
```
`npm run dev` doesn't run the `/api` function, so local dev connects with `VITE_ABLY_KEY` directly.
`vercel dev` runs the function too, and then only `ABLY_API_KEY` is needed.

## Good to know
- Keys are the only "account". Anyone who knows your key could add you and send vibes, so share it only with your partner.
  Changing your key in Settings disconnects everyone who added the old one.
- Notifications appear while the app is open or in the background. When the app is fully closed, a push needs a
  small server-side sender using the saved FCM tokens. That part isn't included yet.
