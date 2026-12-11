# Just Dance Party — Real-Time Multiplayer Web Platform

[![Next.js 15](https://img.shields.io/badge/Next.js-15-000000?style=flat-square&logo=next.js)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![MediaPipe WASM](https://img.shields.io/badge/MediaPipe-Pose_WASM-0097A7?style=flat-square)](https://developers.google.com/mediapipe)
[![LiveKit WebRTC](https://img.shields.io/badge/LiveKit-WebRTC-7C3AED?style=flat-square)](https://livekit.io/)

A real-time multiplayer Just Dance web platform inspired by console editions (**Just Dance 2020–2022 / Just Dance+**), combining **client-side computer vision (MediaPipe Pose WASM)**, **smartphone motion controls**, **LiveKit WebRTC webcams**, and **Supabase Realtime**.

- **Portfolio Showcase:** [jorgetavares.dev/portfolio](https://jorgetavares.dev/portfolio)

---

## Frontend Architecture & Engineering Highlights

- **100% Client-Side Pose Tracking:** Runs **MediaPipe Pose Landmarker (WASM)** directly in the browser and compares live player skeleton landmarks against pre-extracted `pose_track.json` dancer tracks for zero-latency scoring.
- **No-App Smartphone Controller:** Uses native Web APIs (`DeviceMotionEvent` at 30Hz + `WakeLock`) paired via QR code so players can use their phone as a motion controller without installing an app.
- **Multiplayer Sync & Webcams:** Real-time room state, presence, chat, and leaderboards powered by **Supabase Realtime** (Anonymous Auth, PostgreSQL, Presence & Broadcast) alongside **LiveKit WebRTC** video feeds.
- **Responsive Game HUD:** Built in **Next.js 15 (App Router)**, **React 19**, **TypeScript**, and **Tailwind CSS** with synchronized pictograms, SFX cues, and HD song metadata.

---

## Tech Stack

- **Frontend / Full-Stack:** Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS
- **Computer Vision & Sensors:** `@mediapipe/tasks-vision` (WASM), Web `DeviceMotionEvent` + `WakeLock`
- **Real-Time & Data:** LiveKit (`livekit-client`, `@livekit/components-react`), Supabase (Auth, Postgres, Realtime)
- **Media Pipeline:** Cloudflare R2 / OpenNext, FFmpeg, `pose_track.json`

---

## Why `.mp4` Song Videos Are Not Committed

The 27 HD/Full HD videos in `public/songs/` total ~2.5 GB (exceeding GitHub's 100 MB per-file limit). This repository stores the full application code, covers, pictograms, SFX (`public/sfx/`), song metadata (`songdesc.json`, `dtape.json`), and lightweight `pose_track.json` files.

---

## Running Locally

### Prerequisites
- Node.js 20+
- Optional (for local video sync pipeline): Python 3.11+, FFmpeg, `yt-dlp`

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.
