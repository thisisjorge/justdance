import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const SFX_DIR = path.join(process.cwd(), "public", "sfx");
fs.mkdirSync(SFX_DIR, { recursive: true });

const CLIPS = [
  { name: "gold-move.mp3", query: "Just Dance gold move sound effect", maxDurationSec: 12, trimSec: 3.5, lufs: -18 },
  { name: "perfect.mp3", query: "Just Dance perfect sound effect", maxDurationSec: 12, trimSec: 1.6, lufs: -20 },
  { name: "super.mp3", query: "Just Dance super sound effect", maxDurationSec: 12, trimSec: 1.4, lufs: -20 },
  { name: "good.mp3", query: "Just Dance good sound effect", maxDurationSec: 12, trimSec: 1.2, lufs: -21 },
  { name: "ok.mp3", query: "Just Dance ok sound effect", maxDurationSec: 12, trimSec: 1.0, lufs: -22 },
  { name: "miss.mp3", query: "Just Dance x miss sound effect", maxDurationSec: 12, trimSec: 1.0, lufs: -22 },
  { name: "star.mp3", query: "Just Dance star earned sound effect", maxDurationSec: 15, trimSec: 2.2, lufs: -18 },
  { name: "superstar.mp3", query: "Just Dance superstar sound effect", maxDurationSec: 18, trimSec: 3.8, lufs: -17 },
  { name: "megastar.mp3", query: "Just Dance megastar sound effect", maxDurationSec: 18, trimSec: 4.2, lufs: -17 },
  { name: "countdown.mp3", query: "Just Dance countdown 3 2 1 sound effect", maxDurationSec: 15, trimSec: 4.0, lufs: -19 },
  { name: "podium.mp3", query: "Just Dance victory fanfare sound effect", maxDurationSec: 20, trimSec: 4.5, lufs: -18 },
  { name: "player-join.mp3", query: "Just Dance player join sound effect", maxDurationSec: 12, trimSec: 1.4, lufs: -22 },
  { name: "menu-move.mp3", query: "Just Dance menu scroll sound effect", maxDurationSec: 12, trimSec: 0.7, lufs: -25, renormalizeIfExists: true },
  { name: "menu-select.mp3", query: "Just Dance menu select sound effect", maxDurationSec: 12, trimSec: 1.3, lufs: -24, renormalizeIfExists: true },
  { name: "menu-back.mp3", query: "Just Dance menu back sound effect", maxDurationSec: 12, trimSec: 0.9, lufs: -25 },
];

function normalizeExisting(filePath, trimSec, lufs) {
  const tmp = filePath.replace(".mp3", "._norm.mp3");
  try {
    execFileSync(
      "ffmpeg",
      [
        "-y",
        "-i",
        filePath,
        "-t",
        String(trimSec),
        "-af",
        `silenceremove=start_periods=1:start_threshold=-42dB,afade=t=out:st=${Math.max(0.15, trimSec - 0.12).toFixed(2)}:d=0.12,loudnorm=I=${lufs}:TP=-2.0:LRA=11`,
        "-b:a",
        "160k",
        tmp,
      ],
      { stdio: "ignore", timeout: 30000 }
    );
    fs.renameSync(tmp, filePath);
  } catch {
    if (fs.existsSync(tmp)) fs.rmSync(tmp, { force: true });
  }
}

function fetchClip(item) {
  const outPath = path.join(SFX_DIR, item.name);
  if (fs.existsSync(outPath) && fs.statSync(outPath).size > 4000) {
    if (item.renormalizeIfExists) {
      normalizeExisting(outPath, item.trimSec, item.lufs);
      console.log(`[renorm] ${item.name} ajustado para ${item.lufs} LUFS`);
    } else {
      console.log(`[cache] ${item.name}`);
    }
    return true;
  }

  const tempBase = path.join(SFX_DIR, `_raw_${item.name.replace(".mp3", "")}`);
  const tempRaw = `${tempBase}.mp3`;

  try {
    console.log(`[yt-dlp] Buscando ${item.name}...`);
    try {
      execFileSync(
        "yt-dlp",
        [
          `ytsearch3:${item.query}`,
          "--js-runtimes",
          "node",
          "--match-filter",
          `duration <= ${item.maxDurationSec}`,
          "--max-downloads",
          "1",
          "-x",
          "--audio-format",
          "mp3",
          "--no-playlist",
          "-o",
          `${tempBase}.%(ext)s`,
        ],
        { stdio: "pipe", timeout: 45000 }
      );
    } catch (dlErr) {
      if (!fs.existsSync(tempRaw)) throw dlErr;
    }

    if (!fs.existsSync(tempRaw)) throw new Error("Áudio não encontrado");

    execFileSync(
      "ffmpeg",
      [
        "-y",
        "-i",
        tempRaw,
        "-t",
        String(item.trimSec),
        "-af",
        `silenceremove=start_periods=1:start_threshold=-42dB,afade=t=out:st=${Math.max(0.15, item.trimSec - 0.12).toFixed(2)}:d=0.12,loudnorm=I=${item.lufs}:TP=-2.0:LRA=11`,
        "-b:a",
        "160k",
        outPath,
      ],
      { stdio: "ignore", timeout: 30000 }
    );
    fs.rmSync(tempRaw, { force: true });
    console.log(`[OK] ${item.name}`);
    return true;
  } catch {
    for (const f of fs.readdirSync(SFX_DIR)) {
      if (f.startsWith("_raw_")) fs.rmSync(path.join(SFX_DIR, f), { force: true });
    }
    console.warn(`[fallback DSP] ${item.name} usará síntese de estúdio`);
    return false;
  }
}

for (const clip of CLIPS) {
  fetchClip(clip);
}

const available = fs
  .readdirSync(SFX_DIR)
  .filter((f) => f.endsWith(".mp3") && !f.startsWith("_"))
  .sort();

fs.writeFileSync(
  path.join(SFX_DIR, "manifest.json"),
  JSON.stringify({ files: available }, null, 2),
  "utf8"
);
console.log("Manifesto SFX gravado:", available.join(", "));
