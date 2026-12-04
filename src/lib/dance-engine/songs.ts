import { generateVideoDirectCurves } from "./evaluator";
import type { UbiArtSong } from "./types";

/**
 * Converte um arquivo de vídeo local escolhido pelo navegador (Blob URL)
 * em uma faixa jogável em Modo Vídeo Direto sem depender de assets mockados.
 */
export function createLocalVideoSong(file: File): UbiArtSong {
  const objectUrl = URL.createObjectURL(file);
  const cleanTitle = file.name.replace(/\.[^/.]+$/, "");
  const songId = `local-${cleanTitle.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${Date.now()}`;
  const defaultDuration = 180000;
  const generated = generateVideoDirectCurves(songId, defaultDuration, 122);

  return {
    id: songId,
    folderName: cleanTitle,
    sourceMode: "video-direct",
    title: cleanTitle,
    artist: "Vídeo Local",
    bpm: 122,
    durationMs: defaultDuration,
    coachCount: 1,
    difficulty: "Médio",
    accentColor: "#00E5FF",
    coverUrl: null,
    videoUrl: objectUrl,
    audioUrl: null,
    previewAudioUrl: null,
    hasMsmData: false,
    pictograms: [],
    goldMoves: generated.goldMoves,
    moveSpaceCurves: generated.moveSpaceCurves,
    lyrics: [],
  };
}

/**
 * Valida um JSON UbiArt enviado manualmente (caso o usuário importe via modal).
 */
export function parseCustomUbiArtSong(rawJson: string): UbiArtSong {
  const parsed = JSON.parse(rawJson) as Partial<UbiArtSong>;

  if (!parsed || typeof parsed !== "object") {
    throw new Error("JSON inválido: objeto esperado.");
  }
  if (!parsed.title || !parsed.videoUrl) {
    throw new Error("O JSON precisa conter ao menos 'title' e 'videoUrl'.");
  }

  const bpm = typeof parsed.bpm === "number" && parsed.bpm > 40 ? parsed.bpm : 120;
  const durationMs =
    typeof parsed.durationMs === "number" && parsed.durationMs > 5000
      ? parsed.durationMs
      : 180000;

  const songId = parsed.id || `custom-${Date.now()}`;
  const generated = generateVideoDirectCurves(songId, durationMs, bpm);

  return {
    id: songId,
    folderName: parsed.folderName || songId,
    sourceMode: parsed.sourceMode || "ubiart",
    title: parsed.title,
    artist: parsed.artist || "UbiArt Custom Track",
    bpm,
    durationMs,
    coachCount: parsed.coachCount ?? 1,
    difficulty: parsed.difficulty || "Médio",
    accentColor: parsed.accentColor || "#FF2E88",
    coverUrl: parsed.coverUrl ?? null,
    videoUrl: parsed.videoUrl,
    audioUrl: parsed.audioUrl ?? null,
    previewAudioUrl: parsed.previewAudioUrl ?? null,
    hasMsmData: Boolean(parsed.moveSpaceCurves?.length),
    pictograms: Array.isArray(parsed.pictograms) ? parsed.pictograms : [],
    goldMoves: Array.isArray(parsed.goldMoves)
      ? parsed.goldMoves
      : generated.goldMoves,
    moveSpaceCurves:
      Array.isArray(parsed.moveSpaceCurves) && parsed.moveSpaceCurves.length > 0
        ? parsed.moveSpaceCurves
        : generated.moveSpaceCurves,
    lyrics: Array.isArray(parsed.lyrics) ? parsed.lyrics : [],
  };
}
