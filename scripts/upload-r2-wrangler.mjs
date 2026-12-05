#!/usr/bin/env node
/**
 * Sobe todas as pastas de `public/songs/` para o bucket Cloudflare R2 usando `wrangler r2 object put --remote`
 * (usa o login OAuth do Wrangler, sem precisar criar token S3 manualmente).
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const BUCKET = process.env.R2_BUCKET_NAME || "justdance-media";
const SONGS_ROOT = path.join(process.cwd(), "public", "songs");
const CONCURRENCY = Number(process.env.R2_CONCURRENCY || 6);

const ALLOWED_EXT = new Set([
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

function collectFiles(dir, baseDir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectFiles(abs, baseDir));
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (!ALLOWED_EXT.has(ext)) continue;
      const rel = path.relative(baseDir, abs).replace(/\\/g, "/");
      const stat = fs.statSync(abs);
      out.push({ abs, key: `songs/${rel}`, ext, size: stat.size });
    }
  }
  return out;
}

function uploadOne(file) {
  return new Promise((resolve, reject) => {
    const contentType = CONTENT_TYPES[file.ext] || "application/octet-stream";
    const cacheControl =
      file.ext === ".json"
        ? "public, max-age=3600"
        : "public, max-age=31536000, immutable";

    const wranglerJs = path.join(
      process.cwd(),
      "node_modules",
      "wrangler",
      "bin",
      "wrangler.js"
    );

    const args = [
      wranglerJs,
      "r2",
      "object",
      "put",
      `${BUCKET}/${file.key}`,
      "--file",
      file.abs,
      "--content-type",
      contentType,
      "--cache-control",
      cacheControl,
      "--remote",
    ];

    const child = spawn(process.execPath, args, {
      stdio: ["ignore", "pipe", "pipe"],
      shell: false,
    });

    let errText = "";
    child.stderr.on("data", (d) => {
      errText += d.toString();
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(errText.slice(-300) || `wrangler exit ${code}`));
    });
  });
}

async function main() {
  const files = collectFiles(SONGS_ROOT, SONGS_ROOT);
  // Sobe arquivos menores primeiro (JSON/SVG/JPG/MP3) e depois os MP4
  files.sort((a, b) => a.size - b.size);
  const totalMB = (
    files.reduce((acc, f) => acc + f.size, 0) /
    (1024 * 1024)
  ).toFixed(1);
  console.log(
    `[r2-upload] Iniciando upload de ${files.length} arquivos (${totalMB} MB) para ${BUCKET} com concorrência=${CONCURRENCY}...`
  );

  let cursor = 0;
  let done = 0;
  const failures = [];

  async function worker() {
    while (cursor < files.length) {
      const file = files[cursor++];
      let ok = false;
      let lastErr = null;
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          await uploadOne(file);
          ok = true;
          break;
        } catch (err) {
          lastErr = err;
        }
      }
      done += 1;
      const mb = (file.size / (1024 * 1024)).toFixed(1);
      if (ok) {
        if (file.ext === ".mp4" || file.ext === ".mp3" || done % 25 === 0 || done === files.length) {
          console.log(`[${done}/${files.length}] OK ${file.key} (${mb} MB)`);
        }
      } else {
        failures.push({ key: file.key, error: String(lastErr?.message || lastErr) });
        console.error(`[${done}/${files.length}] FAIL ${file.key}: ${lastErr?.message || lastErr}`);
      }
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, files.length) }, () => worker())
  );

  console.log(
    `[r2-upload] Finalizado: ${files.length - failures.length}/${files.length} enviados, ${failures.length} falhas.`
  );
  if (failures.length > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
