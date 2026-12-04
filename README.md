# JUST DANCE PARTY — Plataforma Web Multiplayer de Just Dance

Plataforma web multiplayer em tempo real inspirada no **Just Dance de console (2020–2022 / Just Dance+)**, construída com:

- **Frontend / Backend:** Next.js 15 (App Router, TypeScript, Tailwind CSS)
- **Multiplayer, Chat & Recordes:** Supabase (Auth Anônima, Postgres, Realtime Presence & Broadcast)
- **Webcams em Tempo Real:** LiveKit WebRTC (`livekit-client`, `@livekit/components-react`)
- **Visão Computacional (Webcam):** MediaPipe Pose Landmarker (WASM 100% client-side) comparado em tempo real contra o `pose_track.json` extraído do dançarino real de cada vídeo
- **Controle por Celular:** Web API nativa `DeviceMotionEvent` (30Hz) + `WakeLock`, sem instalar app

---

## Por que os vídeos `.mp4` não estão no GitHub?

Os 27 vídeos em HD/Full HD de `public/songs/` somam **~2,5 GB** (vários acima do limite de 100 MB por arquivo do GitHub). Por isso, o repositório guarda apenas o código, capas, pictogramas, efeitos sonoros (`public/sfx/`), metadados (`songdesc.json`, `dtape.json`) e os arquivos leves `pose_track.json`.

Depois de clonar o projeto, basta rodar **um comando** para baixar todos os vídeos em alta qualidade automaticamente.

---

## Pré-requisitos

Instale na sua máquina antes de rodar:

- **Node.js 20+**
- **Python 3.11+**
- **FFmpeg** e **FFprobe** disponíveis no `PATH`
- **yt-dlp** (`pip install -U yt-dlp`)

---

## Passo a Passo Completo (Do Zero ao Jogo Rodando)

### 1. Clonar e instalar dependências

```bash
git clone https://github.com/thisisjorge/justdance.git
cd justdance

# Dependências Web (Next.js)
npm install

# Dependências Python (download HD, Auto-Trim e extração de poses)
python -m pip install -U yt-dlp opencv-python-headless mediapipe
```

### 2. Baixar todas as músicas automaticamente (HD + Auto-Trim + Poses)

Este comando percorre todas as pastas em `public/songs/`, baixa as coreografias em **1080p 60fps** (fallback mínimo 720p), remove intros/menus/telas de placar automaticamente (**Auto-Trim** + SponsorBlock) e gera/atualiza o `pose_track.json` de cada música:

```bash
python -u scripts/download-and-process.py --mode reprocess-all --workers 4
```

#### (Opcional) Baixar também os áudios/vídeos das 2 músicas secretas (Easter Egg)

As faixas secretas (`bostologia` e `pra-sempre-marco`, desbloqueadas digitando **`bostologia`** na busca do catálogo) usam áudios do SoundCloud mixados nas coreografias. Para montá-las do zero em uma máquina nova:

```bash
node scripts/build-secret-songs.mjs
python scripts/extract_video_poses.py public/songs/bostologia
python scripts/extract_video_poses.py public/songs/pra-sempre-marco
```

> **Baixar qualquer música nova dentro do jogo:** No catálogo, clique em **"Baixar Música"** — o backend (`/api/songs/download`) chama automaticamente `scripts/download-and-process.py --mode download`, já fazendo download em HD, Auto-Trim e extração de `pose_track.json`.

### 3. Configurar variáveis de ambiente (opcional)

Copie `.env.example` para `.env.local` e preencha as chaves do **Supabase** e **LiveKit**:

- Se `.env.local` **não** estiver configurado, o jogo funciona imediatamente em **Modo Demo Local** (webcam local, pareamento de celular via SSE `/api/demo-motion`, chat local e placar em memória).
- Se usar Supabase, execute `supabase/schema.sql` no SQL Editor do projeto e habilite **Anonymous Sign-Ins** em *Authentication → Providers*.

### 4. Subir o servidor e expor via HTTPS (para Webcam remota e Celular)

```bash
# Terminal 1: servidor Next.js na porta 3000
npm run dev

# Terminal 2: túnel HTTPS público (obrigatório para sensores do celular e webcam fora de localhost)
npx cloudflared tunnel --url http://localhost:3000
```

- **No PC (Webcam):** abra `http://localhost:3000`
- **No Celular (Controle):** escaneie o **QR Code** dentro da sala usando a URL `https://...trycloudflare.com` gerada no Terminal 2.

---

## Como Funciona a Pontuação Real (Webcam & Celular)

- **Extração real a 10Hz (`pose_track.json`):** o script `scripts/extract_video_poses.py` recorta os 22% inferiores da tela (ignorando pictogramas e legendas) e extrai os vetores unitários dos braços/tronco, velocidades normalizadas dos punhos e os **Gold Moves** reais do coach.
- **Modo Espelhado + Anti-Auto-PERFECT:** a webcam compara seu esqueleto espelhado em tempo real contra o dançarino (`±180ms` de tolerância humana): **60%** similaridade de pose + **25%** direção de movimento + **15%** energia, com bloqueio rigoroso para jogador parado (`X` / 0 pts).
- **Calibração ao vivo (Debug):** abra o ícone de **Engrenagem (Configurações)** dentro da sala e ative **"Mostrar % de Sincronia (Debug)"** para ver sua precisão em tempo real (`0%–100%`) sobre o vídeo da webcam.

---

## Scripts Úteis

| Comando | O que faz |
| --- | --- |
| `npm run dev` | Inicia o servidor Next.js em `http://localhost:3000` |
| `npm run build` | Compila a versão de produção |
| `python -u scripts/download-and-process.py --mode reprocess-all --workers 4` | Baixa em 1080p/720p, aplica Auto-Trim e gera `pose_track.json` para todo o catálogo |
| `python scripts/extract_video_poses.py public/songs/<pasta>` | Re-extrai apenas o `pose_track.json` de uma música específica |
| `node scripts/build-secret-songs.mjs` | Baixa e monta as 2 músicas secretas com áudio do SoundCloud |
| `node scripts/fetch-jd-sfx.mjs` | Rebaixa os 11 efeitos sonoros oficiais em `public/sfx/` |
