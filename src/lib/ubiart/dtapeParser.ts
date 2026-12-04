import type {
  KaraokeLine,
  KaraokeToken,
  UbiArtGoldMove,
  UbiArtPictogram,
} from "@/lib/dance-engine/types";

export interface ParsedMusicTrack {
  bpm: number;
  durationMs: number;
  videoStartTimeSec: number;
  beatMarkersMs: number[];
}

export interface ParsedSongDesc {
  title?: string;
  artist?: string;
  bpm?: number;
  durationMs?: number;
  coachCount?: number;
  difficulty?: "Fácil" | "Médio" | "Intenso" | "Extremo";
  difficultyLevel?: 1 | 2 | 3 | 4;
  year?: number;
  secret?: boolean;
  secretCode?: string;
  edition?: string;
  accentColor?: string;
  secondaryColor?: string;
}

export interface MotionClipRef {
  id: string;
  startMs: number;
  endMs: number;
  durationMs: number;
  msmBasename: string;
  isGoldMove: boolean;
  coachId: number;
  expectedDirection?: { x: number; y: number; z: number };
  targetEnergy?: number;
}

export interface ParsedDtapeResult {
  pictograms: UbiArtPictogram[];
  motionClips: MotionClipRef[];
  goldMoves: UbiArtGoldMove[];
}

/**
 * Remove bytes nulos finais (`\0`) que a engine UbiArt grava no fim de arquivos `.ckd`.
 */
export function cleanCkdJsonText(rawText: string): string {
  const firstBrace = rawText.indexOf("{");
  const lastBrace = rawText.lastIndexOf("}");
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    return rawText.replace(/\0+$/g, "").trim();
  }
  return rawText.slice(firstBrace, lastBrace + 1);
}

export function safeParseCkdJson<T = Record<string, unknown>>(
  rawText: string
): T | null {
  try {
    return JSON.parse(cleanCkdJsonText(rawText)) as T;
  } catch {
    return null;
  }
}

export function extractBasenameNoExt(filePath: string): string {
  const normalized = filePath.replace(/\\/g, "/");
  const file = normalized.split("/").pop() || normalized;
  return file.replace(/\.[^/.]+$/, "").toLowerCase();
}

/**
 * Converte ticks da UbiArt (24 ticks = 1 batida) em milissegundos exatos.
 * Quando `beatMarkersMs` está presente (do musictrack.tpl.ckd), interpola linearmente
 * entre as batidas reais da música para tolerar variações de andamento.
 */
export function ticksToMs(
  ticks: number,
  bpm: number,
  beatMarkersMs?: number[]
): number {
  const beatIndexFloat = ticks / 24;

  if (beatMarkersMs && beatMarkersMs.length >= 2) {
    if (beatIndexFloat <= 0) {
      const beatDur = beatMarkersMs[1] - beatMarkersMs[0];
      return Math.max(0, Math.round(beatMarkersMs[0] + beatIndexFloat * beatDur));
    }

    const lowIdx = Math.floor(beatIndexFloat);
    if (lowIdx >= beatMarkersMs.length - 1) {
      const last = beatMarkersMs.length - 1;
      const beatDur = beatMarkersMs[last] - beatMarkersMs[last - 1];
      return Math.round(
        beatMarkersMs[last] + (beatIndexFloat - last) * beatDur
      );
    }

    const frac = beatIndexFloat - lowIdx;
    const t0 = beatMarkersMs[lowIdx];
    const t1 = beatMarkersMs[lowIdx + 1];
    return Math.round(t0 + frac * (t1 - t0));
  }

  const msPerBeat = 60000 / Math.max(50, bpm);
  return Math.max(0, Math.round(beatIndexFloat * msPerBeat));
}

export function parseMusicTrackCkd(rawText: string): ParsedMusicTrack | null {
  const json = safeParseCkdJson<Record<string, unknown>>(rawText);
  if (!json) return null;

  const components = Array.isArray(json.COMPONENTS)
    ? (json.COMPONENTS as Array<Record<string, unknown>>)
    : [];
  const firstComp = components[0] ?? json;
  const trackData =
    (firstComp.trackData as Record<string, unknown> | undefined) ?? firstComp;
  const structure =
    (trackData.structure as Record<string, unknown> | undefined) ?? trackData;

  const rawMarkers = Array.isArray(structure.markers)
    ? (structure.markers as number[])
    : [];

  // UbiArt armazena markers em samples de áudio a 48kHz
  const beatMarkersMs = rawMarkers
    .filter((m) => typeof m === "number" && Number.isFinite(m))
    .map((sample) => (sample / 48000) * 1000);

  let bpm = 120;
  if (beatMarkersMs.length >= 4) {
    const span = beatMarkersMs[beatMarkersMs.length - 1] - beatMarkersMs[0];
    if (span > 0) {
      const avgBeatMs = span / (beatMarkersMs.length - 1);
      bpm = Math.round(60000 / avgBeatMs);
    }
  } else if (typeof structure.bpm === "number") {
    bpm = structure.bpm;
  }

  const videoStartTimeSec =
    typeof structure.videoStartTime === "number"
      ? Math.abs(structure.videoStartTime)
      : 0;

  const durationMs =
    beatMarkersMs.length > 0
      ? Math.round(beatMarkersMs[beatMarkersMs.length - 1] + 2500)
      : 180000;

  return {
    bpm: Math.max(60, Math.min(200, bpm)),
    durationMs,
    videoStartTimeSec,
    beatMarkersMs,
  };
}

function rgbArrayToHex(colorArr: unknown): string | undefined {
  if (!Array.isArray(colorArr) || colorArr.length < 3) return undefined;
  // UbiArt usa [A, R, G, B] em float 0..1 ou [R, G, B]
  const offset = colorArr.length === 4 ? 1 : 0;
  const r = Math.round(Math.min(1, Math.max(0, Number(colorArr[offset]))) * 255);
  const g = Math.round(
    Math.min(1, Math.max(0, Number(colorArr[offset + 1]))) * 255
  );
  const b = Math.round(
    Math.min(1, Math.max(0, Number(colorArr[offset + 2]))) * 255
  );
  const toHex = (n: number) => n.toString(16).padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function parseSongDescCkd(rawText: string): ParsedSongDesc {
  const json = safeParseCkdJson<Record<string, unknown>>(rawText);
  if (!json) return {};

  const components = Array.isArray(json.COMPONENTS)
    ? (json.COMPONENTS as Array<Record<string, unknown>>)
    : [];
  const desc = components[0] ?? json;

  const rawDiff = Number(desc.Difficulty ?? desc.difficulty ?? 2);
  let difficulty: ParsedSongDesc["difficulty"] = "Médio";
  let difficultyLevel: 1 | 2 | 3 | 4 = 2;
  if (rawDiff <= 1) {
    difficulty = "Fácil";
    difficultyLevel = 1;
  } else if (rawDiff === 2) {
    difficulty = "Médio";
    difficultyLevel = 2;
  } else if (rawDiff === 3) {
    difficulty = "Intenso";
    difficultyLevel = 3;
  } else if (rawDiff >= 4) {
    difficulty = "Extremo";
    difficultyLevel = 4;
  }

  const defaultColors = desc.DefaultColors as
    | Record<string, unknown>
    | undefined;
  const accentColor =
    (typeof desc.AccentColor === "string" ? desc.AccentColor : undefined) ??
    rgbArrayToHex(defaultColors?.theme) ??
    rgbArrayToHex(defaultColors?.lyrics) ??
    undefined;

  const secondaryColor =
    typeof desc.SecondaryColor === "string" ? desc.SecondaryColor : undefined;

  return {
    title:
      typeof desc.Title === "string"
        ? desc.Title
        : typeof desc.title === "string"
          ? desc.title
          : undefined,
    artist:
      typeof desc.Artist === "string"
        ? desc.Artist
        : typeof desc.artist === "string"
          ? desc.artist
          : undefined,
    bpm: typeof desc.BPM === "number" ? desc.BPM : undefined,
    durationMs: typeof desc.DurationMs === "number" ? desc.DurationMs : undefined,
    coachCount:
      typeof desc.NumCoach === "number"
        ? desc.NumCoach
        : typeof desc.coachCount === "number"
          ? desc.coachCount
          : undefined,
    difficulty,
    difficultyLevel,
    year: typeof desc.Year === "number" ? desc.Year : undefined,
    secret: Boolean(desc.secret),
    secretCode:
      typeof desc.secretCode === "string"
        ? desc.secretCode.toLowerCase()
        : undefined,
    edition: typeof desc.edition === "string" ? desc.edition : undefined,
    accentColor,
    secondaryColor,
  };
}

export function parseDtapeCkd(
  rawText: string,
  options: {
    bpm: number;
    beatMarkersMs?: number[];
    pictoUrlByBasename: Map<string, string>;
  }
): ParsedDtapeResult {
  const json = safeParseCkdJson<Record<string, unknown>>(rawText);
  if (!json) {
    return { pictograms: [], motionClips: [], goldMoves: [] };
  }

  const rawClips = Array.isArray(json.Clips)
    ? (json.Clips as Array<Record<string, unknown>>)
    : Array.isArray(json.clips)
      ? (json.clips as Array<Record<string, unknown>>)
      : [];

  const pictograms: UbiArtPictogram[] = [];
  const motionClips: MotionClipRef[] = [];
  const goldMoves: UbiArtGoldMove[] = [];

  rawClips.forEach((clip, idx) => {
    const className = String(clip.__class ?? clip.type ?? "");
    const startTicks = Number(clip.StartTime ?? clip.startTime ?? 0);
    const durationTicks = Number(clip.Duration ?? clip.duration ?? 24);
    const startMs = ticksToMs(startTicks, options.bpm, options.beatMarkersMs);
    const endMs = ticksToMs(
      startTicks + durationTicks,
      options.bpm,
      options.beatMarkersMs
    );
    const durationMs = Math.max(250, endMs - startMs);

    if (className === "PictogramClip" || className.includes("Pictogram")) {
      const pictoPath = String(clip.PictoPath ?? clip.pictoPath ?? "");
      const basename = extractBasenameNoExt(pictoPath);
      const imageUrl = options.pictoUrlByBasename.get(basename);

      pictograms.push({
        id: `picto-${idx}-${startMs}`,
        timeMs: startMs,
        durationMs,
        name: basename || `Passo ${idx + 1}`,
        imageUrl,
      });
    } else if (className === "MotionClip" || className.includes("Motion")) {
      const classifierPath = String(
        clip.ClassifierPath ?? clip.classifierPath ?? ""
      );
      const msmBasename = extractBasenameNoExt(classifierPath);
      const isGoldMove = Number(clip.GoldMove ?? clip.goldMove ?? 0) === 1;
      const coachId = Number(clip.CoachId ?? clip.coachId ?? 0);

      // Filtra apenas coach 0 (ou único coach) para evitar duplicação das mesmas janelas na pista solo
      if (coachId === 0) {
        const rawDir = clip.ExpectedDirection as
          | { x?: number; y?: number; z?: number }
          | undefined;
        const expectedDirection =
          rawDir &&
          typeof rawDir.x === "number" &&
          typeof rawDir.y === "number" &&
          typeof rawDir.z === "number"
            ? { x: rawDir.x, y: rawDir.y, z: rawDir.z }
            : undefined;
        const targetEnergy =
          typeof clip.TargetEnergy === "number" ? clip.TargetEnergy : undefined;

        motionClips.push({
          id: `motion-${idx}-${startMs}`,
          startMs,
          endMs: Math.max(startMs + 450, endMs),
          durationMs,
          msmBasename,
          isGoldMove,
          coachId,
          expectedDirection,
          targetEnergy,
        });

        if (isGoldMove) {
          goldMoves.push({
            id: `gold-${idx}-${startMs}`,
            startMs,
            endMs: Math.max(startMs + 500, endMs),
            name: msmBasename || "GOLD MOVE",
            expectedDirection: { x: 0.4, y: 0.85, z: 0.2 },
            minEnergy: 2.8,
          });
        }
      }
    } else if (className === "GoldEffectClip" || className.includes("Gold")) {
      goldMoves.push({
        id: `goldeffect-${idx}-${startMs}`,
        startMs,
        endMs: Math.max(startMs + 600, endMs),
        name: "GOLD MOVE",
        expectedDirection: { x: 0.4, y: 0.85, z: 0.2 },
        minEnergy: 2.8,
      });
    }
  });

  // Marca isGoldMove nos pictogramas próximos a janelas de Gold Move
  for (const picto of pictograms) {
    if (
      goldMoves.some(
        (gm) => Math.abs(gm.startMs - picto.timeMs) <= 450
      )
    ) {
      picto.isGoldMove = true;
    }
  }

  pictograms.sort((a, b) => a.timeMs - b.timeMs);
  motionClips.sort((a, b) => a.startMs - b.startMs);
  goldMoves.sort((a, b) => a.startMs - b.startMs);

  return { pictograms, motionClips, goldMoves };
}

export function parseKtapeCkd(
  rawText: string,
  options: {
    bpm: number;
    beatMarkersMs?: number[];
  }
): KaraokeLine[] {
  const json = safeParseCkdJson<Record<string, unknown>>(rawText);
  if (!json) return [];

  const rawClips = Array.isArray(json.Clips)
    ? (json.Clips as Array<Record<string, unknown>>)
    : Array.isArray(json.clips)
      ? (json.clips as Array<Record<string, unknown>>)
      : [];

  const karaokeClips = rawClips
    .filter((c) => {
      const cls = String(c.__class ?? c.type ?? "");
      return cls === "KaraokeClip" || cls.includes("Karaoke");
    })
    .map((clip) => {
      const startTicks = Number(clip.StartTime ?? clip.startTime ?? 0);
      const durTicks = Number(clip.Duration ?? clip.duration ?? 12);
      const startMs = ticksToMs(startTicks, options.bpm, options.beatMarkersMs);
      const endMs = Math.max(
        startMs + 120,
        ticksToMs(startTicks + durTicks, options.bpm, options.beatMarkersMs)
      );
      const text = String(clip.Lyrics ?? clip.lyrics ?? "");
      const isEndOfLine = Number(clip.IsEndOfLine ?? clip.isEndOfLine ?? 0) === 1;
      return { text, startMs, endMs, isEndOfLine };
    })
    .filter((c) => c.text.length > 0)
    .sort((a, b) => a.startMs - b.startMs);

  const lines: KaraokeLine[] = [];
  let currentTokens: KaraokeToken[] = [];

  for (let i = 0; i < karaokeClips.length; i++) {
    const token = karaokeClips[i];
    const prev = currentTokens[currentTokens.length - 1];

    // Quebra de linha se houve pausa longa (> 2.2s) desde o último token
    if (prev && token.startMs - prev.endMs > 2200) {
      lines.push({
        id: `line-${lines.length}-${currentTokens[0].startMs}`,
        startMs: currentTokens[0].startMs,
        endMs: prev.endMs,
        tokens: currentTokens,
      });
      currentTokens = [];
    }

    currentTokens.push({
      text: token.text,
      startMs: token.startMs,
      endMs: token.endMs,
    });

    if (token.isEndOfLine || i === karaokeClips.length - 1) {
      lines.push({
        id: `line-${lines.length}-${currentTokens[0].startMs}`,
        startMs: currentTokens[0].startMs,
        endMs: token.endMs,
        tokens: currentTokens,
      });
      currentTokens = [];
    }
  }

  return lines;
}
