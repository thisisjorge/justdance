import { promises as fs } from "fs";
import path from "path";
import zlib from "zlib";
import { NextResponse } from "next/server";
import staticCatalog from "@/data/catalog.json";
import { parseMsmBuffer, type ParsedMsmMove } from "@/lib/ubiart/msmParser";
import {
  extractBasenameNoExt,
  parseDtapeCkd,
  parseKtapeCkd,
  parseMusicTrackCkd,
  parseSongDescCkd,
} from "@/lib/ubiart/dtapeParser";
import { generateVideoDirectCurves } from "@/lib/dance-engine/evaluator";
import type {
  UbiArtMoveSpaceCurve,
  UbiArtSong,
} from "@/lib/dance-engine/types";

export const dynamic = "force-dynamic";

interface ScannedFile {
  absPath: string;
  relPath: string; // relativo à pasta da música (com /)
  name: string;
  lower: string;
}

async function walkDirectory(
  rootDir: string,
  currentDir: string
): Promise<ScannedFile[]> {
  const entries = await fs.readdir(currentDir, { withFileTypes: true });
  const results: ScannedFile[] = [];

  for (const entry of entries) {
    const absPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      const nested = await walkDirectory(rootDir, absPath);
      results.push(...nested);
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

function toPublicSongUrl(folderName: string, relPath: string): string {
  const encodedFolder = encodeURIComponent(folderName);
  const encodedParts = relPath
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
  return `/songs/${encodedFolder}/${encodedParts}`;
}

/**
 * Decodifica arquivos `.ckd` da UbiArt (UTF-8 puro com trailing `\0` ou comprimido em zlib).
 */
function decodeCkdBuffer(buf: Buffer): string {
  if (buf.length >= 2) {
    // Zlib direto (0x78 0x9C / 0x78 0xDA / 0x78 0x01)
    if (buf[0] === 0x78 && (buf[1] === 0x9c || buf[1] === 0xda || buf[1] === 0x01)) {
      try {
        return zlib.inflateSync(buf).toString("utf8");
      } catch {
        // segue para tentativas abaixo
      }
    }
    // Cabeçalho UbiArt de 8 bytes seguido de stream zlib
    if (
      buf.length >= 10 &&
      buf[8] === 0x78 &&
      (buf[9] === 0x9c || buf[9] === 0xda || buf[9] === 0x01)
    ) {
      try {
        return zlib.inflateSync(buf.subarray(8)).toString("utf8");
      } catch {
        // segue para utf8
      }
    }
  }
  return buf.toString("utf8");
}

async function parseSongFolder(
  songsRoot: string,
  folderName: string
): Promise<UbiArtSong | null> {
  const folderPath = path.join(songsRoot, folderName);
  const files = await walkDirectory(folderPath, folderPath);
  if (files.length === 0) return null;

  // Vídeos suportados (.webm / .mp4) — prioriza vídeo principal da coreografia (não preview)
  const videoFiles = files.filter(
    (f) => f.lower.endsWith(".webm") || f.lower.endsWith(".mp4")
  );
  if (videoFiles.length === 0) return null;

  const mainVideo =
    videoFiles.find(
      (f) => !f.lower.includes("preview") && !f.lower.includes("mappreview")
    ) ?? videoFiles[0];

  // Áudios separados (.ogg / .mp3 / .wav)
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

  // Capa e pictogramas (suporta .png, .jpg, .webp e .svg)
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

  // Pictogramas (.png em pictos/ ou qualquer subpasta pictos)
  const pictoFiles = imageFiles.filter((f) =>
    f.relPath.toLowerCase().includes("pictos/")
  );
  const pictoUrlByBasename = new Map<string, string>();
  for (const pf of pictoFiles) {
    pictoUrlByBasename.set(
      extractBasenameNoExt(pf.name),
      toPublicSongUrl(folderName, pf.relPath)
    );
  }

  // Arquivos UbiArt (.dtape.ckd, .ktape.ckd, musictrack.tpl.ckd, songdesc.tpl.ckd, .msm)
  const dtapeFile =
    files.find(
      (f) =>
        f.lower.endsWith(".dtape.ckd") ||
        f.lower.endsWith("_tml_dance.dtape.ckd") ||
        f.lower === "dtape.json" ||
        f.lower === "timeline.json"
    ) ?? null;

  const ktapeFile =
    files.find(
      (f) =>
        f.lower.endsWith(".ktape.ckd") ||
        f.lower.endsWith("_tml_karaoke.ktape.ckd") ||
        f.lower === "ktape.json"
    ) ?? null;

  const musicTrackFile =
    files.find(
      (f) =>
        f.lower.includes("musictrack") &&
        (f.lower.endsWith(".ckd") || f.lower.endsWith(".json"))
    ) ?? null;

  const songDescFile =
    files.find(
      (f) =>
        f.lower.includes("songdesc") &&
        (f.lower.endsWith(".ckd") || f.lower.endsWith(".json"))
    ) ?? null;

  const msmFiles = files.filter((f) => f.lower.endsWith(".msm"));
  const poseTrackFile =
    files.find((f) => f.lower === "pose_track.json") ?? null;

  const hasRealUbiArtTape = Boolean(
    (dtapeFile && dtapeFile.lower.endsWith(".ckd")) ||
      (ktapeFile && ktapeFile.lower.endsWith(".ckd")) ||
      msmFiles.length > 0
  );

  const isUbiArtMode = Boolean(
    dtapeFile || msmFiles.length > 0 || pictoFiles.length > 0
  );

  // 1. SongDesc
  let descMeta: ReturnType<typeof parseSongDescCkd> = {};
  if (songDescFile) {
    const buf = await fs.readFile(songDescFile.absPath);
    descMeta = parseSongDescCkd(decodeCkdBuffer(buf));
  }

  // 2. MusicTrack (BPM + markers) com fallback nos metadados do songdesc.json
  let bpm = descMeta.bpm ?? 122;
  let durationMs = descMeta.durationMs ?? 180000;
  let beatMarkersMs: number[] | undefined;

  if (musicTrackFile) {
    const buf = await fs.readFile(musicTrackFile.absPath);
    const mt = parseMusicTrackCkd(decodeCkdBuffer(buf));
    if (mt) {
      bpm = mt.bpm;
      durationMs = mt.durationMs;
      beatMarkersMs = mt.beatMarkersMs;
    }
  }

  // 3. Parse dos arquivos binários `.msm` (MoveSpace)
  const msmByBasename = new Map<string, ParsedMsmMove>();
  for (const mf of msmFiles) {
    const buf = await fs.readFile(mf.absPath);
    const arrayBuffer = buf.buffer.slice(
      buf.byteOffset,
      buf.byteOffset + buf.byteLength
    );
    const base = extractBasenameNoExt(mf.name);
    msmByBasename.set(base, parseMsmBuffer(arrayBuffer, base));
  }

  // 4. Parse da timeline `.dtape.ckd` e `.ktape.ckd`
  let pictograms = [] as UbiArtSong["pictograms"];
  let goldMoves = [] as UbiArtSong["goldMoves"];
  let moveSpaceCurves: UbiArtMoveSpaceCurve[] = [];
  let lyrics = [] as UbiArtSong["lyrics"];

  if (dtapeFile) {
    const buf = await fs.readFile(dtapeFile.absPath);
    const parsedDtape = parseDtapeCkd(decodeCkdBuffer(buf), {
      bpm,
      beatMarkersMs,
      pictoUrlByBasename,
    });

    pictograms = parsedDtape.pictograms;
    goldMoves = parsedDtape.goldMoves;

    moveSpaceCurves = parsedDtape.motionClips.map((clip) => {
      const msm = msmByBasename.get(clip.msmBasename);
      return {
        id: clip.id,
        name: msm?.moveName || clip.msmBasename || "Move",
        startMs: clip.startMs,
        endMs: clip.endMs,
        expectedDirection: msm?.expectedDirection ??
          clip.expectedDirection ?? {
            x: 0.35,
            y: 0.85,
            z: 0.2,
          },
        targetEnergy:
          msm?.targetEnergy ??
          clip.targetEnergy ??
          (clip.isGoldMove ? 9.5 : 6.8),
        minEnergy: msm?.minEnergy ?? (clip.isGoldMove ? 2.6 : 1.8),
        isGoldMove: clip.isGoldMove,
        msmSignature: msm?.signature,
      };
    });

    const lastEnd = Math.max(
      pictograms[pictograms.length - 1]?.timeMs ?? 0,
      moveSpaceCurves[moveSpaceCurves.length - 1]?.endMs ?? 0
    );
    if (lastEnd > 10000 && durationMs === 180000) {
      durationMs = lastEnd + 3000;
    }
  } else if (msmByBasename.size > 0) {
    // Se a pasta tiver `.msm` avulsos sem `.dtape`, distribui em sequência ao longo da música
    let cursorMs = 3000;
    let idx = 0;
    for (const msm of msmByBasename.values()) {
      const durMs = Math.round(msm.moveDurationSec * 1000);
      moveSpaceCurves.push({
        id: `msm-${idx}-${cursorMs}`,
        name: msm.moveName,
        startMs: cursorMs,
        endMs: cursorMs + durMs,
        expectedDirection: msm.expectedDirection,
        targetEnergy: msm.targetEnergy,
        minEnergy: msm.minEnergy,
        isGoldMove: idx > 0 && idx % 8 === 0,
        msmSignature: msm.signature,
      });
      cursorMs += durMs + 600;
      idx += 1;
    }
  }

  // Se não houver pictos no dtape mas existirem PNGs em pictos/, distribui uniformemente
  if (pictograms.length === 0 && pictoFiles.length > 0) {
    const stepMs = Math.max(1200, Math.floor((durationMs - 4000) / pictoFiles.length));
    pictograms = pictoFiles.map((pf, idx) => ({
      id: `picto-auto-${idx}`,
      timeMs: 2500 + idx * stepMs,
      durationMs: Math.round(stepMs * 0.85),
      name: extractBasenameNoExt(pf.name),
      imageUrl: toPublicSongUrl(folderName, pf.relPath),
    }));
  }

  if (ktapeFile) {
    const buf = await fs.readFile(ktapeFile.absPath);
    lyrics = parseKtapeCkd(decodeCkdBuffer(buf), { bpm, beatMarkersMs });
  }

  // Modo Vídeo Direto: gera timeline rítmica inicial (será refinada pela duração real no <video>)
  if (moveSpaceCurves.length === 0) {
    const fallback = generateVideoDirectCurves(folderName, durationMs, bpm);
    moveSpaceCurves = fallback.moveSpaceCurves;
    if (goldMoves.length === 0) {
      goldMoves = fallback.goldMoves;
    }
  }

  const songId = folderName.toLowerCase().replace(/[^a-z0-9-_]+/g, "-");

  // Cache-bust baseado no mtime do vídeo para refletir imediatamente após "Trocar Vídeo"
  let videoVer = "";
  try {
    const stat = await fs.stat(mainVideo.absPath);
    videoVer = `?v=${Math.floor(stat.mtimeMs)}`;
  } catch {
    videoVer = "";
  }

  return {
    id: songId,
    folderName,
    sourceMode: hasRealUbiArtTape ? "ubiart" : "video-direct",
    title: descMeta.title || folderName.replace(/[_-]+/g, " "),
    artist:
      descMeta.artist ||
      (isUbiArtMode ? "UbiArt Extracted Map" : "Vídeo Coreografia HD"),
    bpm,
    durationMs,
    coachCount: descMeta.coachCount ?? 1,
    difficulty: descMeta.difficulty ?? "Médio",
    difficultyLevel: descMeta.difficultyLevel ?? 2,
    year: descMeta.year,
    secret: descMeta.secret,
    secretCode: descMeta.secretCode,
    edition: descMeta.edition,
    accentColor: descMeta.accentColor ?? (isUbiArtMode ? "#FF1E8A" : "#00C2FF"),
    secondaryColor: descMeta.secondaryColor ?? "#FFD000",
    coverUrl: coverFile
      ? `${toPublicSongUrl(folderName, coverFile.relPath)}${videoVer}`
      : null,
    videoUrl: `${toPublicSongUrl(folderName, mainVideo.relPath)}${videoVer}`,
    audioUrl: mainAudio ? toPublicSongUrl(folderName, mainAudio.relPath) : null,
    previewAudioUrl: previewAudio
      ? toPublicSongUrl(folderName, previewAudio.relPath)
      : mainAudio
        ? toPublicSongUrl(folderName, mainAudio.relPath)
        : null,
    poseTrackUrl: poseTrackFile
      ? `${toPublicSongUrl(folderName, poseTrackFile.relPath)}${videoVer}`
      : null,
    dtapeUrl: dtapeFile ? toPublicSongUrl(folderName, dtapeFile.relPath) : null,
    hasPoseTrack: Boolean(poseTrackFile),
    hasRealUbiArtTape,
    hasMsmData: msmFiles.length > 0,
    pictograms,
    goldMoves,
    moveSpaceCurves,
    lyrics,
  };
}

function prefixSongUrl(
  url: string | null | undefined,
  mediaBase: string
): string | null {
  if (!url) return null;
  if (!mediaBase || /^https?:\/\//i.test(url)) return url;
  if (url.startsWith("/")) return `${mediaBase}${url}`;
  return `${mediaBase}/${url}`;
}

function hydrateCatalogSong(song: UbiArtSong, mediaBase: string): UbiArtSong {
  return {
    ...song,
    coverUrl: prefixSongUrl(song.coverUrl, mediaBase),
    videoUrl: prefixSongUrl(song.videoUrl, mediaBase) ?? song.videoUrl,
    audioUrl: prefixSongUrl(song.audioUrl, mediaBase),
    previewAudioUrl: prefixSongUrl(song.previewAudioUrl, mediaBase),
    poseTrackUrl: prefixSongUrl(song.poseTrackUrl, mediaBase),
    dtapeUrl: prefixSongUrl(song.dtapeUrl, mediaBase),
    pictograms: (song.pictograms ?? []).map((p) => ({
      ...p,
      imageUrl: prefixSongUrl(p.imageUrl, mediaBase) ?? undefined,
    })),
  };
}

export async function GET() {
  const mediaBase = (process.env.NEXT_PUBLIC_MEDIA_BASE_URL || "")
    .trim()
    .replace(/\/+$/, "");
  const isDevLocal =
    process.env.NODE_ENV === "development" && !mediaBase && !process.env.CF_PAGES;

  // Em produção na Cloudflare (ou com NEXT_PUBLIC_MEDIA_BASE_URL ativo), serve do catálogo estático
  if (!isDevLocal) {
    const rawSongs = (staticCatalog.songs ?? []) as unknown as UbiArtSong[];
    const songs = rawSongs.map((s) => hydrateCatalogSong(s, mediaBase));
    return NextResponse.json({
      songs,
      songsDir: mediaBase || "catalog.json",
      count: songs.length,
      localToolsAvailable: false,
    });
  }

  const songsRoot = path.join(process.cwd(), "public", "songs");

  try {
    await fs.mkdir(songsRoot, { recursive: true });
    const entries = await fs.readdir(songsRoot, { withFileTypes: true });
    const folders = entries
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort((a, b) => a.localeCompare(b));

    const parsed = await Promise.all(
      folders.map((folder) => parseSongFolder(songsRoot, folder))
    );
    const songs = parsed.filter((s): s is UbiArtSong => s !== null);

    if (songs.length === 0 && Array.isArray(staticCatalog.songs)) {
      const fallbackSongs = (
        staticCatalog.songs as unknown as UbiArtSong[]
      ).map((s) => hydrateCatalogSong(s, mediaBase));
      return NextResponse.json({
        songs: fallbackSongs,
        songsDir: "catalog.json",
        count: fallbackSongs.length,
        localToolsAvailable: true,
      });
    }

    return NextResponse.json({
      songs,
      songsDir: "public/songs",
      count: songs.length,
      localToolsAvailable: true,
    });
  } catch (err) {
    return NextResponse.json(
      {
        songs: [],
        songsDir: "public/songs",
        localToolsAvailable: true,
        error:
          err instanceof Error ? err.message : "Falha ao escanear public/songs",
      },
      { status: 500 }
    );
  }
}
