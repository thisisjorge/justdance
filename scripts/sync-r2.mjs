#!/usr/bin/env node
/**
 * Sobe todas as pastas de `public/songs/` para o bucket Cloudflare R2 (`songs/<slug>/...`).
 * - Pula arquivos já existentes no bucket com o mesmo tamanho (updates instantâneos).
 * - Define Content-Type e Cache-Control otimizados para streaming MP4 com Range Requests.
 * - Gera/atualiza `r2-cors.json` pronto para colar nas configurações CORS do bucket R2.
 */
import fs from "node:fs";
import path from "node:path";
import {
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";

const ROOT = process.cwd();
const SONGS_ROOT = path.join(ROOT, "public", "songs");
const CORS_FILE = path.join(ROOT, "r2-cors.json");

const ALLOWED_EXTENSIONS = new Set([
  ".mp4",
  ".webm",
  ".mp3",
  ".ogg",
  ".wav",
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".svg",
  ".json",
]);

const CONTENT_TYPES = {
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".wav": "audio/wav",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
};

function loadEnvFiles() {
  for (const fname of [".env.local", ".env"]) {
    const fpath = path.join(ROOT, fname);
    if (!fs.existsSync(fpath)) continue;
    const lines = fs.readFileSync(fpath, "utf8").split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (!process.env[key]) {
        process.env[key] = val;
      }
    }
  }
}

function writeCorsTemplate() {
  const cors = [
    {
      AllowedOrigins: ["*"],
      AllowedMethods: ["GET", "HEAD"],
      AllowedHeaders: ["Range", "If-None-Match", "If-Modified-Since", "Content-Type"],
      ExposeHeaders: ["Accept-Ranges", "Content-Range", "Content-Length", "ETag"],
      MaxAgeSeconds: 86400,
    },
  ];
  fs.writeFileSync(CORS_FILE, JSON.stringify(cors, null, 2) + "\n", "utf8");
}

function collectSongFiles(dir, baseDir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectSongFiles(abs, baseDir));
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (!ALLOWED_EXTENSIONS.has(ext)) continue;
      const rel = path.relative(baseDir, abs).replace(/\\/g, "/");
      const stat = fs.statSync(abs);
      out.push({
        absPath: abs,
        key: `songs/${rel}`,
        ext,
        size: stat.size,
      });
    }
  }
  return out;
}

async function listRemoteObjects(s3, bucket) {
  const remoteMap = new Map();
  let token = undefined;
  do {
    const res = await s3.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        Prefix: "songs/",
        ContinuationToken: token,
      })
    );
    for (const item of res.Contents ?? []) {
      if (item.Key && typeof item.Size === "number") {
        remoteMap.set(item.Key, item.Size);
      }
    }
    token = res.IsTruncated ? res.NextContinuationToken : undefined;
  } while (token);
  return remoteMap;
}

async function runPool(items, concurrency, worker) {
  let cursor = 0;
  async function next() {
    while (cursor < items.length) {
      const idx = cursor++;
      await worker(items[idx], idx);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, () => next())
  );
}

async function main() {
  loadEnvFiles();
  writeCorsTemplate();

  const accountId = process.env.R2_ACCOUNT_ID;
  const accessKeyId = process.env.R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
  const bucket = process.env.R2_BUCKET_NAME;

  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) {
    console.error(
      "Erro: configure R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY e R2_BUCKET_NAME no .env.local antes de rodar npm run sync:r2."
    );
    console.error("Arquivo r2-cors.json foi gerado na raiz do projeto.");
    process.exit(1);
  }

  if (!fs.existsSync(SONGS_ROOT)) {
    console.error(`Pasta não encontrada: ${SONGS_ROOT}`);
    process.exit(1);
  }

  const s3 = new S3Client({
    region: "auto",
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId, secretAccessKey },
  });

  console.log(`[sync:r2] Listando arquivos existentes em s3://${bucket}/songs/...`);
  const remoteMap = await listRemoteObjects(s3, bucket);
  const localFiles = collectSongFiles(SONGS_ROOT, SONGS_ROOT);

  const toUpload = localFiles.filter((f) => remoteMap.get(f.key) !== f.size);
  const skipped = localFiles.length - toUpload.length;
  const totalMB = (
    toUpload.reduce((acc, f) => acc + f.size, 0) /
    (1024 * 1024)
  ).toFixed(1);

  console.log(
    `[sync:r2] Encontrados ${localFiles.length} arquivos locais | ${skipped} já sincronizados | ${toUpload.length} para enviar (${totalMB} MB).`
  );

  if (toUpload.length === 0) {
    console.log("[sync:r2] Bucket R2 já está 100% atualizado!");
    return;
  }

  let done = 0;
  await runPool(toUpload, 4, async (file) => {
    const contentType = CONTENT_TYPES[file.ext] || "application/octet-stream";
    const cacheControl =
      file.ext === ".json"
        ? "public, max-age=3600"
        : "public, max-age=31536000, immutable";

    const body = fs.createReadStream(file.absPath);
    await s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: file.key,
        Body: body,
        ContentLength: file.size,
        ContentType: contentType,
        CacheControl: cacheControl,
      })
    );
    done += 1;
    const sizeMB = (file.size / (1024 * 1024)).toFixed(1);
    console.log(`[${done}/${toUpload.length}] OK ${file.key} (${sizeMB} MB)`);
  });

  console.log(`[sync:r2] Upload concluído! ${done} arquivos enviados para ${bucket}.`);
}

main().catch((err) => {
  console.error("[sync:r2] Falha:", err);
  process.exit(1);
});
