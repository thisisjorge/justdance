#!/usr/bin/env node
/**
 * Escaneia todas as pastas em `public/songs/` e gera um catálogo estático leve
 * em `src/data/catalog.json` para deploy na Cloudflare (sem depender de `fs` no Edge).
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const SONGS_ROOT = path.join(ROOT, "public", "songs");
const OUT_FILE = path.join(ROOT, "src", "data", "catalog.json");

function walkDir(rootDir, currentDir) {
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  const results = [];
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const absPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkDir(rootDir, absPath));
    } else if (entry.isFile()) {
      const relPath = path.relative(rootDir, absPath).replace(/\\/g, "/");
      results.push({
        absPath,
        relPath,
        name: entry.name,
        lower: entry.name.toLowerCase(),
      });
    }
  }
  return results;
}

function toPublicSongUrl(folderName, relPath) {
  const encodedFolder = encodeURIComponent(folderName);
  const encodedParts = relPath
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
  return `/songs/${encodedFolder}/${encodedParts}`;
}

function extractBase(name) {
  return name.replace(/\.[^.]+$/, "").toLowerCase();
}

function mapDifficulty(level) {
  const n = Number(level);
  if (n <= 1) return { label: "Fácil", level: 1 };
  if (n === 2) return { label: "Médio", level: 2 };
  if (n === 3) return { label: "Intenso", level: 3 };
  return { label: "Extremo", level: 4 };
}

function parseSongFolder(folderName) {
  const folderPath = path.join(SONGS_ROOT, folderName);
  const files = walkDir(folderPath, folderPath);
  if (files.length === 0) return null;

  const videoFiles = files.filter(
    (f) => f.lower.endsWith(".webm") || f.lower.endsWith(".mp4")
  );
  if (videoFiles.length === 0) return null;

  const mainVideo =
    videoFiles.find(
      (f) => !f.lower.includes("preview") && !f.lower.includes("mappreview")
    ) ?? videoFiles[0];

  const audioFiles = files.filter(
    (f) =>
      f.lower.endsWith(".ogg") ||
      f.lower.endsWith(".mp3") ||
      f.lower.endsWith(".wav")
  );
  const previewAudio =
    audioFiles.find((f) => f.lower.includes("preview")) ?? null;
  const mainAudio =
    audioFiles.find((f) => !f.lower.includes("preview")) ?? null;

  const imageFiles = files.filter(
    (f) =>
      f.lower.endsWith(".png") ||
      f.lower.endsWith(".jpg") ||
      f.lower.endsWith(".jpeg") ||
      f.lower.endsWith(".webp") ||
      f.lower.endsWith(".svg")
  );
  const coverFile =
    imageFiles.find(
      (f) =>
        f.lower.includes("cover") ||
        f.lower.includes("albumcoach") ||
        f.lower.includes("album")
    ) ??
    imageFiles.find((f) => !f.relPath.toLowerCase().includes("pictos/")) ??
    null;

  const pictoFiles = imageFiles.filter((f) =>
    f.relPath.toLowerCase().includes("pictos/")
  );

  const songDescFile =
    files.find(
      (f) =>
        f.lower.includes("songdesc") &&
        (f.lower.endsWith(".json") || f.lower.endsWith(".ckd"))
    ) ?? null;

  const dtapeFile =
    files.find(
      (f) =>
        f.lower.endsWith(".dtape.ckd") ||
        f.lower === "dtape.json" ||
        f.lower === "timeline.json"
    ) ?? null;

  const ktapeFile =
    files.find(
      (f) => f.lower.endsWith(".ktape.ckd") || f.lower === "ktape.json"
    ) ?? null;

  const msmFiles = files.filter((f) => f.lower.endsWith(".msm"));
  const poseTrackFile =
    files.find((f) => f.lower === "pose_track.json") ?? null;

  const hasRealUbiArtTape = Boolean(
    (dtapeFile && dtapeFile.lower.endsWith(".ckd")) ||
      (ktapeFile && ktapeFile.lower.endsWith(".ckd")) ||
      msmFiles.length > 0
  );

  let desc = {};
  if (songDescFile) {
    try {
      const raw = fs.readFileSync(songDescFile.absPath, "utf8").replace(/\0+$/, "");
      desc = JSON.parse(raw);
    } catch {
      desc = {};
    }
  }

  const bpm = Number(desc.BPM ?? desc.bpm ?? 122) || 122;
  let durationMs = Number(desc.DurationMs ?? desc.durationMs ?? 180000) || 180000;
  const diff = mapDifficulty(desc.Difficulty ?? desc.difficultyLevel ?? 2);

  let goldMoves = [];
  if (poseTrackFile) {
    try {
      const pt = JSON.parse(fs.readFileSync(poseTrackFile.absPath, "utf8"));
      if (Number.isFinite(pt.durationMs) && pt.durationMs > 10000) {
        durationMs = pt.durationMs;
      }
      if (Array.isArray(pt.goldMoves)) {
        goldMoves = pt.goldMoves.map((gm) => ({
          id: gm.id,
          startMs: gm.startMs,
          endMs: gm.endMs,
          name: gm.name || "Gold Move",
          expectedDirection: { x: 0.45, y: 0.88, z: 0.2 },
          minEnergy: 2.4,
        }));
      }
    } catch {
      // ignora erro de parse
    }
  }

  const songId = folderName.toLowerCase().replace(/[^a-z0-9-_]+/g, "-");

  return {
    id: songId,
    folderName,
    sourceMode: hasRealUbiArtTape ? "ubiart" : "video-direct",
    title: desc.Title || desc.title || folderName.replace(/[_-]+/g, " "),
    artist: desc.Artist || desc.artist || "Just Dance HD",
    bpm,
    durationMs,
    coachCount: Number(desc.NumCoach ?? desc.coachCount ?? 1) || 1,
    difficulty: diff.label,
    difficultyLevel: diff.level,
    year: desc.Year ?? desc.year,
    secret: desc.secret === true ? true : undefined,
    secretCode: desc.secretCode || undefined,
    edition: desc.edition || undefined,
    accentColor: desc.AccentColor || desc.accentColor || "#FF1E8A",
    secondaryColor: desc.SecondaryColor || desc.secondaryColor || "#00E5FF",
    coverUrl: coverFile ? toPublicSongUrl(folderName, coverFile.relPath) : null,
    videoUrl: toPublicSongUrl(folderName, mainVideo.relPath),
    audioUrl: mainAudio ? toPublicSongUrl(folderName, mainAudio.relPath) : null,
    previewAudioUrl: previewAudio
      ? toPublicSongUrl(folderName, previewAudio.relPath)
      : mainAudio
        ? toPublicSongUrl(folderName, mainAudio.relPath)
        : null,
    poseTrackUrl: poseTrackFile
      ? toPublicSongUrl(folderName, poseTrackFile.relPath)
      : null,
    dtapeUrl: dtapeFile ? toPublicSongUrl(folderName, dtapeFile.relPath) : null,
    hasPoseTrack: Boolean(poseTrackFile),
    hasRealUbiArtTape,
    hasMsmData: msmFiles.length > 0,
    pictograms: pictoFiles.slice(0, 12).map((pf, idx) => ({
      id: `picto-${idx}`,
      timeMs: 3000 + idx * 4000,
      durationMs: 2500,
      name: extractBase(pf.name),
      imageUrl: toPublicSongUrl(folderName, pf.relPath),
    })),
    goldMoves,
    moveSpaceCurves: [],
    lyrics: [],
  };
}

function main() {
  if (!fs.existsSync(SONGS_ROOT)) {
    console.error(`Pasta não encontrada: ${SONGS_ROOT}`);
    process.exit(1);
  }

  const folders = fs
    .readdirSync(SONGS_ROOT, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort((a, b) => a.localeCompare(b));

  const songs = folders.map(parseSongFolder).filter(Boolean);
  const secretCount = songs.filter((s) => s.secret).length;

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(
    OUT_FILE,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        count: songs.length,
        songs,
      },
      null,
      2
    ),
    "utf8"
  );

  console.log(
    `[catalog:build] Gerado ${path.relative(ROOT, OUT_FILE)} com ${songs.length} músicas (${secretCount} secretas).`
  );
}

main();
