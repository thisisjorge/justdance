# JUST PARTY — Plataforma Web Multiplayer de Just Dance

Plataforma multiplayer em tempo real construída com **Next.js 15 (App Router, TypeScript, Tailwind CSS)**, **Supabase (Auth Anônima, Postgres, Realtime Presence & Broadcast)**, **LiveKit (WebRTC Webcams)**, **MediaPipe Pose Landmarker (WASM 100% client-side)** e **DeviceMotionEvent + WakeLock** para smartphones.

## Setup Rápido

1. Copie `.env.example` para `.env.local` e preencha suas credenciais do Supabase e LiveKit:
   - Se as variáveis não estiverem configuradas, a aplicação entra automaticamente em **Modo Demo Local** (câmera local, simulação de sensores, chat local e coreografia procedural), permitindo testar imediatamente.
2. No painel SQL do Supabase, execute `supabase/schema.sql` e habilite **Anonymous Sign-Ins** em Authentication → Providers.
3. Instale e rode:

```bash
npm install
npm run dev
```

> **Nota para Mobile (`DeviceMotionEvent`):** O iOS Safari e o Android Chrome exigem contexto seguro (**HTTPS**) para acessar os sensores de movimento quando acessados por IP de rede local. Use um túnel HTTPS (ex.: `cloudflared tunnel --url http://localhost:3000` ou `ngrok http 3000`) ao parear celulares reais.
