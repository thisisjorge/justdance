# Deploy 100% Gratuito na Cloudflare (Workers + R2)

Este guia coloca o **JUST DANCE PARTY** no ar com **deploy automático pelo GitHub** (`thisisjorge/justdance`) e todas as **27 músicas em HD/Full HD** hospedadas gratuitamente no **Cloudflare R2** (10 GB de armazenamento + egress gratuito).

---

## Arquitetura Híbrida

- **App Web + APIs (Cloudflare Workers via OpenNext):** serve o Next.js 15, `public/sfx/` (efeitos sonoros leves) e o catálogo estático [src/data/catalog.json](src/data/catalog.json).
- **Mídia das Músicas (Cloudflare R2):** hospeda `.mp4`, `.mp3` (incluindo os áudios exclusivos do SoundCloud de `bostologia` e `pra-sempre-marco`), capas e `pose_track.json` com suporte nativo a **Range Requests** (seek fluido).
- **Edição Local (`npm run dev`):** você e o Cauê podem baixar/trocar músicas localmente usando Python (`yt-dlp` + `ffmpeg` + MediaPipe) e publicar novas faixas com 2 comandos (`npm run catalog:build` + `npm run sync:r2`). Em produção na Cloudflare, os botões de YouTube ficam ocultos automaticamente.

---

## Passo 1 — Criar o Bucket Público no Cloudflare R2 + CORS

1. Acesse o painel da Cloudflare → **R2 Object Storage** → **Create bucket**.
2. Nome sugerido: `justdance-media` (região automática).
3. Abra o bucket → aba **Settings**:
   - Em **Public Access**, clique em **Allow Access** no **R2.dev subdomain** (ou conecte um domínio próprio).
   - Copie a URL pública gerada, ex.: `https://pub-xxxxxxxxxxxx.r2.dev`.
   - Em **CORS Policy**, clique em **Edit CORS Policy**, cole o conteúdo exato do arquivo [`r2-cors.json`](r2-cors.json) da raiz do projeto e salve:

```json
[
  {
    "AllowedOrigins": ["*"],
    "AllowedMethods": ["GET", "HEAD"],
    "AllowedHeaders": ["Range", "If-None-Match", "If-Modified-Since", "Content-Type"],
    "ExposeHeaders": ["Accept-Ranges", "Content-Range", "Content-Length", "ETag"],
    "MaxAgeSeconds": 86400
  }
]
```

4. Ainda em **R2 Object Storage** (menu lateral) → **Manage R2 API Tokens** → **Create API token**:
   - Permissões: **Object Read & Write** no bucket `justdance-media`.
   - Copie `Account ID`, `Access Key ID` e `Secret Access Key`.

---

## Passo 2 — Subir as 27 Músicas para o R2 (`npm run sync:r2`)

1. No seu PC (pasta `d:\justdance`), crie/edite o `.env.local` preenchendo as credenciais do R2:

```env
R2_ACCOUNT_ID=seu_account_id
R2_ACCESS_KEY_ID=sua_access_key
R2_SECRET_ACCESS_KEY=sua_secret_key
R2_BUCKET_NAME=justdance-media
```

2. Gere o catálogo atualizado e suba todas as 27 músicas para o R2:

```bash
npm run catalog:build
npm run sync:r2
```

> O script pula automaticamente arquivos que já existem no bucket com o mesmo tamanho — futuras atualizações sobem em segundos.

---

## Passo 3 — Deploy Automático pelo GitHub na Cloudflare (e acesso para o Cauê)

### Opção A — Deploy Automático via GitHub (Recomendado para trabalhar com o Cauê)

1. No painel da Cloudflare → **Workers & Pages** → **Create** → **Workers** → **Import a repository**.
2. Conecte o repositório **`thisisjorge/justdance`** (branch `main`).
3. Configure o build:
   - **Build command:** `npm run cf:build`
   - **Deploy command:** `npx wrangler deploy`
4. Em **Settings → Variables and Secrets**, adicione:
   - `NEXT_PUBLIC_MEDIA_BASE_URL` = `https://pub-xxxxxxxxxxxx.r2.dev` *(URL pública do seu bucket R2, sem barra `/` no final)*
   - `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_ANON_KEY` *(para multiplayer online real, salas, chat e recordes)*
   - `NEXT_PUBLIC_LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` *(para grid de webcams WebRTC entre amigos)*
5. Clique em **Save and Deploy**. A cada `git push` na `main`, a Cloudflare recompila e publica automaticamente!

### Opção B — Deploy Direto pelo Terminal

```bash
npx wrangler login
npm run cf:deploy
```

### Adicionar o Cauê ao Projeto

1. **GitHub:** acesse `https://github.com/thisisjorge/justdance/settings/access` → **Add people** → adicione o usuário do Cauê com permissão **Write** (ou **Admin**).
2. **Cloudflare (opcional, para ele ver logs e variáveis):** no painel Cloudflare → **Manage Account → Members** → **Invite** o e-mail do Cauê.

---

## Fluxo do Dia a Dia (Quando Você ou o Cauê Adicionarem Músicas Novas)

1. Rodar localmente com `npm run dev` (com `NEXT_PUBLIC_MEDIA_BASE_URL` vazio no `.env.local`).
2. Baixar/trocar a música pelo jogo ou via `python scripts/download-and-process.py`.
3. Publicar as novas músicas + atualizar o site:

```bash
npm run catalog:build
npm run sync:r2
git add src/data/catalog.json
git commit -m "feat: add new song to catalog"
git push origin main
```

Pronto — a Cloudflare detecta o push e coloca o novo catálogo no ar automaticamente!
