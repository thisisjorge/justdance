import {
  GOLD_MOVE_BONUS,
  RATING_POINTS,
  type EvaluationResult,
  type LiveSyncTelemetry,
  type MotionSample,
  type MoveRating,
  type PlayerPoseFrame,
  type PlayerRole,
  type PoseTrackData,
  type PoseTrackFrame,
  type PoseTrackWindow,
  type UbiArtMoveSpaceCurve,
  type UbiArtSong,
  type Vec2,
  type Vec3,
} from "./types";

function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function norm(v: Vec3): number {
  return Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
}

function dot2(a: Vec2, b: Vec2): number {
  return a[0] * b[0] + a[1] * b[1];
}

function norm2(v: Vec2): number {
  return Math.hypot(v[0], v[1]);
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

/**
 * Compensação de reação humana (Best-of-Window):
 * O jogador vê o coach em `t` e reage ~250ms depois, então testamos encaixe em [t - 450ms, t + 120ms].
 */
const REACTION_OFFSETS_MS = [-120, -40, 40, 120, 200, 280, 360, 450] as const;
const MIN_PLAYER_SPEED_GATE = 0.20;
const MIN_COACH_ACTIVE_ENERGY = 0.42;
const TARGET_SUBWINDOW_MS = 750;

/** Subdivide janelas longas do pose_track em sub-janelas contínuas de ~750ms estilo Kinect/Just Dance */
export function buildContinuousPoseWindows(
  windows: PoseTrackWindow[]
): PoseTrackWindow[] {
  const out: PoseTrackWindow[] = [];
  for (const w of windows) {
    const dur = w.endMs - w.startMs;
    if (dur < 1200) {
      out.push(w);
      continue;
    }
    const parts = Math.max(2, Math.round(dur / TARGET_SUBWINDOW_MS));
    const partDur = dur / parts;
    for (let i = 0; i < parts; i++) {
      const startMs = Math.round(w.startMs + i * partDur);
      const endMs =
        i === parts - 1 ? w.endMs : Math.round(w.startMs + (i + 1) * partDur);
      // Mantém Gold Move apenas na sub-janela de pico (última metade) para não duplicar bônus
      const isGoldPart = w.isGold && i === parts - 1;
      out.push({
        ...w,
        id: `${w.id}-s${i}`,
        startMs,
        endMs,
        isGold: isGoldPart,
        name: isGoldPart ? w.name : `${w.name}`,
      });
    }
  }
  return out;
}

export interface StarProgress {
  stars: number; // 0..5
  progress: number; // 0..1
  isSuperstar: boolean;
  isMegastar: boolean;
}

export function calculateStars(
  score: number,
  maxPossibleScore: number
): StarProgress {
  const safeMax = Math.max(maxPossibleScore, 1500);
  const progress = Math.min(1, score / (safeMax * 0.84));
  const fiveStarThreshold = safeMax * 0.68;
  const superstarThreshold = safeMax * 0.76;
  const megastarThreshold = safeMax * 0.84;

  let stars = 0;
  if (score >= fiveStarThreshold) {
    stars = 5;
  } else {
    stars = Math.min(4.9, Number(((score / fiveStarThreshold) * 5).toFixed(1)));
  }

  return {
    stars,
    progress,
    isSuperstar: score >= superstarThreshold && score < megastarThreshold,
    isMegastar: score >= megastarThreshold,
  };
}

export function getSongMaxScore(
  song: UbiArtSong,
  poseTrack?: PoseTrackData | null
): number {
  if (poseTrack && poseTrack.windows.length > 0) {
    const expanded = buildContinuousPoseWindows(poseTrack.windows);
    let total = 0;
    for (const w of expanded) {
      total += RATING_POINTS.PERFECT + (w.isGold ? GOLD_MOVE_BONUS : 0);
    }
    return Math.max(total, 2000);
  }

  let total = 0;
  for (const curve of song.moveSpaceCurves) {
    total += RATING_POINTS.PERFECT;
    if (curve.isGoldMove) {
      total += GOLD_MOVE_BONUS;
    }
  }
  for (const gm of song.goldMoves) {
    const alreadyInCurve = song.moveSpaceCurves.some(
      (c) => c.isGoldMove && Math.abs(c.startMs - gm.startMs) < 250
    );
    if (!alreadyInCurve) {
      total += RATING_POINTS.PERFECT + GOLD_MOVE_BONUS;
    }
  }
  return Math.max(total, 2000);
}

/**
 * Gera curvas rítmicas de fallback quando não há pose_track.json nem .dtape.ckd (ex.: MP4 local do PC).
 */
export function generateVideoDirectCurves(
  songId: string,
  durationMs: number,
  bpm = 122
): {
  moveSpaceCurves: UbiArtMoveSpaceCurve[];
  goldMoves: UbiArtSong["goldMoves"];
} {
  const safeDuration = Math.max(durationMs, 10000);
  const beatMs = 60000 / Math.max(70, Math.min(180, bpm));
  const stepMs = beatMs * 4;
  const directions: Vec3[] = [
    { x: 0.2, y: 1.0, z: 0.1 },
    { x: 1.0, y: 0.25, z: 0.15 },
    { x: 0.15, y: 0.2, z: 1.0 },
    { x: -0.85, y: 0.5, z: 0.15 },
    { x: 0.0, y: -1.0, z: 0.2 },
    { x: 0.65, y: 0.75, z: 0.15 },
  ];

  const moveSpaceCurves: UbiArtMoveSpaceCurve[] = [];
  const goldMoves: UbiArtSong["goldMoves"] = [];

  let cursor = 2500;
  let idx = 0;

  while (cursor + stepMs <= safeDuration - 1200) {
    const isGold = idx > 0 && idx % 8 === 0;
    const dir = directions[idx % directions.length];
    const startMs = Math.round(cursor);
    const endMs = Math.round(cursor + stepMs * 0.78);

    moveSpaceCurves.push({
      id: `${songId}-vd-move-${idx}`,
      name: isGold ? `Gold Move #${Math.floor(idx / 8)}` : `Passo ${idx + 1}`,
      startMs,
      endMs,
      expectedDirection: dir,
      targetEnergy: isGold ? 9.6 : 7.0,
      minEnergy: isGold ? 2.6 : 1.7,
      isGoldMove: isGold,
    });

    if (isGold) {
      goldMoves.push({
        id: `${songId}-vd-gold-${idx}`,
        startMs,
        endMs,
        name: `Gold Move #${Math.floor(idx / 8)}`,
        expectedDirection: dir,
        minEnergy: 2.6,
      });
    }

    cursor += stepMs;
    idx += 1;
  }

  return { moveSpaceCurves, goldMoves };
}

function comparePosePair(
  player: PlayerPoseFrame,
  coach: PoseTrackFrame
): { poseSim: number; dirSim: number } {
  let poseWeighted = 0;
  let poseTotalWeight = 0;

  const segs: Array<[Vec2, Vec2, number, boolean]> = [
    [player.lu, coach.lu, 1.0, coach.vis[0] === 1],
    [player.lf, coach.lf, 1.0, coach.vis[0] === 1],
    [player.ru, coach.ru, 1.0, coach.vis[1] === 1],
    [player.rf, coach.rf, 1.0, coach.vis[1] === 1],
    [player.tt, coach.tt, 0.45, true],
  ];

  const leftVisiblePlayer = player.vis[0] === 1;
  const rightVisiblePlayer = player.vis[1] === 1;

  for (let i = 0; i < segs.length; i++) {
    const [pVec, cVec, weight, coachSegVisible] = segs[i];
    if (!coachSegVisible) continue;
    poseTotalWeight += weight;

    // Se o coach está usando este braço e ele sumiu no jogador, não dá pontuação grátis
    if ((i === 0 || i === 1) && !leftVisiblePlayer) continue;
    if ((i === 2 || i === 3) && !rightVisiblePlayer) continue;

    const pn = norm2(pVec);
    const cn = norm2(cVec);
    if (pn > 0.2 && cn > 0.2) {
      const cosA = dot2(pVec, cVec) / (pn * cn);
      // Curva suave: tolera micro-desvios angulares (~15-20°) naturais da webcam sem aliviar braço errado
      const smoothPose =
        cosA >= 0.94 ? 1.0 : cosA > 0 ? Math.pow(cosA, 0.78) : 0;
      poseWeighted += smoothPose * weight;
    }
  }

  const poseSim = poseTotalWeight > 0 ? poseWeighted / poseTotalWeight : 0;

  // Similaridade de direção da velocidade dos punhos (penaliza direção oposta)
  let dirSum = 0;
  let dirCount = 0;

  const wristPairs: Array<[Vec2, Vec2, boolean]> = [
    [player.lv, coach.lv, coach.vis[0] === 1 && leftVisiblePlayer],
    [player.rv, coach.rv, coach.vis[1] === 1 && rightVisiblePlayer],
  ];

  for (const [pVel, cVel, bothVis] of wristPairs) {
    const cSpeed = norm2(cVel);
    if (cSpeed <= 0.25) continue;
    dirCount += 1;
    if (!bothVis) {
      dirSum += 0;
      continue;
    }
    const pSpeed = norm2(pVel);
    if (pSpeed < 0.15) {
      dirSum += 0;
      continue;
    }
    const cosVel = dot2(pVel, cVel) / (pSpeed * cSpeed);
    dirSum += cosVel < 0 ? cosVel * 0.45 : cosVel;
  }

  const dirSim = dirCount > 0 ? dirSum / dirCount : poseSim;
  return { poseSim, dirSim };
}

function ratingFromConfidence(confidence: number): MoveRating {
  if (confidence >= 0.80) return "PERFECT";
  if (confidence >= 0.66) return "SUPER";
  if (confidence >= 0.52) return "GOOD";
  if (confidence >= 0.38) return "OK";
  return "X";
}

/**
 * Avaliador Híbrido Real (Sensação Just Dance / Kinect):
 * - Webcam (`PoseTrackData` ativo): sub-janelas contínuas de ~750ms com compensação de
 *   reação humana [t - 450ms, t + 120ms] + `syncOffsetMs` configurável:
 *   55% pose dos braços + 30% ritmo/energia de movimento + 15% direção geral,
 *   mantendo bloqueio rígido para jogador parado (X / 0 pts).
 * - Celular (`DeviceMotionEvent` 30Hz): avalia contra as janelas reais derivadas de `pose_track.json`.
 */
export class HybridMoveEvaluator {
  private buffer: MotionSample[] = [];
  private poseBuffer: PlayerPoseFrame[] = [];
  private poseTrack: PoseTrackData | null = null;
  private evalWindows: PoseTrackWindow[] = [];
  private syncOffsetMs = 0;
  private evaluatedMoveIds = new Set<string>();
  private readonly maxBufferMs = 5000;
  private readonly latencyPaddingMs = 480;

  public setSyncOffsetMs(offsetMs: number): void {
    this.syncOffsetMs = Math.max(-400, Math.min(400, Math.round(offsetMs)));
  }

  public getSyncOffsetMs(): number {
    return this.syncOffsetMs;
  }

  public setPoseTrack(track: PoseTrackData | null): void {
    this.poseTrack = track;
    this.evalWindows = track ? buildContinuousPoseWindows(track.windows) : [];
    this.evaluatedMoveIds.clear();
  }

  public getPoseTrack(): PoseTrackData | null {
    return this.poseTrack;
  }

  public reset(): void {
    this.buffer = [];
    this.poseBuffer = [];
    this.evaluatedMoveIds.clear();
  }

  public pushSample(sample: MotionSample, songTimeMs: number): void {
    this.buffer.push({
      ...sample,
      ts: songTimeMs,
    });

    const cutoff = songTimeMs - this.maxBufferMs;
    while (this.buffer.length > 0 && this.buffer[0].ts < cutoff) {
      this.buffer.shift();
    }
  }

  public pushPoseFrame(frame: PlayerPoseFrame, songTimeMs: number): void {
    this.poseBuffer.push({
      ...frame,
      ts: songTimeMs,
    });

    const cutoff = songTimeMs - this.maxBufferMs;
    while (this.poseBuffer.length > 0 && this.poseBuffer[0].ts < cutoff) {
      this.poseBuffer.shift();
    }
  }

  public evaluateReadyMoves(
    song: UbiArtSong,
    songTimeMs: number,
    playerRole: PlayerRole = "webcam"
  ): EvaluationResult[] {
    const results: EvaluationResult[] = [];

    if (this.poseTrack && this.evalWindows.length > 0) {
      const waitMs = Math.max(260, 460 + Math.max(0, this.syncOffsetMs));
      for (const win of this.evalWindows) {
        if (this.evaluatedMoveIds.has(win.id)) continue;
        if (songTimeMs >= win.endMs + waitMs) {
          this.evaluatedMoveIds.add(win.id);
          results.push(
            playerRole === "mobile"
              ? this.scoreMobileWindow(win, songTimeMs)
              : this.scorePoseWindow(win, songTimeMs)
          );
        }
      }
      return results;
    }

    // Fallback para vídeos locais sem pose_track.json
    for (const curve of song.moveSpaceCurves) {
      if (this.evaluatedMoveIds.has(curve.id)) continue;

      if (songTimeMs >= curve.endMs + this.latencyPaddingMs) {
        this.evaluatedMoveIds.add(curve.id);
        results.push(this.scoreFallbackCurve(curve, songTimeMs));
      }
    }

    return results;
  }

  public getLiveTelemetry(songTimeMs: number): LiveSyncTelemetry {
    if (!this.poseTrack || this.poseTrack.frames.length === 0) {
      return {
        similarityPct: 0,
        posePct: 0,
        dirPct: 0,
        isStillBlocked: false,
        coachActive: false,
        hasPoseTrack: false,
      };
    }

    const coachWindow = this.poseTrack.frames.filter(
      (f) =>
        f.ok === 1 &&
        f.t >= songTimeMs - 500 - this.syncOffsetMs &&
        f.t <= songTimeMs + 180 - this.syncOffsetMs
    );
    if (coachWindow.length === 0) {
      return {
        similarityPct: 0,
        posePct: 0,
        dirPct: 0,
        isStillBlocked: false,
        coachActive: false,
        hasPoseTrack: true,
      };
    }

    const coachMeanE =
      coachWindow.reduce((acc, f) => acc + f.e, 0) / coachWindow.length;
    const coachActive = coachMeanE >= MIN_COACH_ACTIVE_ENERGY;

    const recentPlayer = this.poseBuffer.filter(
      (f) => f.ts >= songTimeMs - 450 && f.ts <= songTimeMs + 100
    );
    const validPlayer = recentPlayer.filter((f) => f.valid);
    const avgSpeed =
      validPlayer.length > 0
        ? validPlayer.reduce((acc, f) => acc + f.speed, 0) / validPlayer.length
        : 0;

    if (
      validPlayer.length === 0 ||
      (coachActive && avgSpeed < MIN_PLAYER_SPEED_GATE)
    ) {
      return {
        similarityPct: 0,
        posePct: 0,
        dirPct: 0,
        isStillBlocked: coachActive,
        coachActive,
        hasPoseTrack: true,
      };
    }

    const latestPlayer = validPlayer[validPlayer.length - 1];
    let bestCombined = 0;
    let bestPose = 0;
    let bestDir = 0;

    for (const offset of REACTION_OFFSETS_MS) {
      const targetT = songTimeMs - offset - this.syncOffsetMs;
      let nearestCoach: PoseTrackFrame | null = null;
      let bestDt = 150;
      for (const cf of coachWindow) {
        const dt = Math.abs(cf.t - targetT);
        if (dt < bestDt) {
          bestDt = dt;
          nearestCoach = cf;
        }
      }
      if (!nearestCoach) continue;
      const { poseSim, dirSim } = comparePosePair(latestPlayer, nearestCoach);
      const ratio = avgSpeed / Math.max(coachMeanE, 0.45);
      const energyScore =
        ratio > 3.5 ? Math.max(0.3, 1 - (ratio - 3.5) * 0.22) : Math.min(1, ratio);
      const raw = poseSim * 0.55 + energyScore * 0.3 + dirSim * 0.15;
      const guarded = poseSim < 0.32 ? Math.min(raw, 0.36) : raw;
      const combined = clamp01(guarded);
      if (combined > bestCombined) {
        bestCombined = combined;
        bestPose = poseSim;
        bestDir = Math.max(0, dirSim);
      }
    }

    return {
      similarityPct: Math.round(bestCombined * 100),
      posePct: Math.round(bestPose * 100),
      dirPct: Math.round(bestDir * 100),
      isStillBlocked: false,
      coachActive,
      hasPoseTrack: true,
    };
  }

  private scorePoseWindow(
    win: PoseTrackWindow,
    evaluatedAt: number
  ): EvaluationResult {
    const coachFrames =
      this.poseTrack?.frames.filter(
        (f) => f.ok === 1 && f.t >= win.startMs && f.t <= win.endMs
      ) ?? [];

    const playerFrames = this.poseBuffer.filter(
      (f) =>
        f.ts >= win.startMs - 180 + this.syncOffsetMs &&
        f.ts <= win.endMs + 480 + this.syncOffsetMs
    );
    const validPlayer = playerFrames.filter((f) => f.valid);
    const validRatio =
      playerFrames.length > 0 ? validPlayer.length / playerFrames.length : 0;

    if (validPlayer.length < 2 || validRatio < 0.30 || coachFrames.length === 0) {
      return {
        moveId: win.id,
        moveName: win.name,
        rating: "X",
        points: RATING_POINTS.X,
        goldBonus: 0,
        totalAwarded: 0,
        isGoldMove: win.isGold,
        energyRatio: 0,
        directionAlignment: 0,
        evaluatedAt,
      };
    }

    const avgPlayerSpeed =
      validPlayer.reduce((acc, f) => acc + f.speed, 0) / validPlayer.length;

    // Gate rigoroso anti-parado: se o usuário está parado enquanto o coach dança -> X
    if (
      win.coachEnergy >= MIN_COACH_ACTIVE_ENERGY &&
      avgPlayerSpeed < MIN_PLAYER_SPEED_GATE
    ) {
      return {
        moveId: win.id,
        moveName: win.name,
        rating: "X",
        points: RATING_POINTS.X,
        goldBonus: 0,
        totalAwarded: 0,
        isGoldMove: win.isGold,
        energyRatio: 0,
        directionAlignment: 0,
        evaluatedAt,
      };
    }

    let bestPoseSim = 0;
    let bestDirSim = 0;
    let bestWeightedSum = -1e9;

    // Best-of-Window na reação humana [t - 450ms, t + 120ms] + syncOffsetMs
    for (const offsetMs of REACTION_OFFSETS_MS) {
      let poseSum = 0;
      let dirSum = 0;
      let matched = 0;

      for (const cf of coachFrames) {
        const targetPlayerTs = cf.t + offsetMs + this.syncOffsetMs;
        let nearest: PlayerPoseFrame | null = null;
        let bestDt = 150;
        for (const pf of validPlayer) {
          const dt = Math.abs(pf.ts - targetPlayerTs);
          if (dt < bestDt) {
            bestDt = dt;
            nearest = pf;
          }
        }
        if (!nearest) continue;
        const { poseSim, dirSim } = comparePosePair(nearest, cf);
        poseSum += poseSim;
        dirSum += dirSim;
        matched += 1;
      }

      if (matched === 0) continue;
      const meanPose = poseSum / matched;
      const meanDir = dirSum / matched;
      const wSum = meanPose * 0.55 + meanDir * 0.15;
      if (wSum > bestWeightedSum) {
        bestWeightedSum = wSum;
        bestPoseSim = meanPose;
        bestDirSim = meanDir;
      }
    }

    if (bestWeightedSum < -1e8) {
      return {
        moveId: win.id,
        moveName: win.name,
        rating: "X",
        points: RATING_POINTS.X,
        goldBonus: 0,
        totalAwarded: 0,
        isGoldMove: win.isGold,
        energyRatio: 0,
        directionAlignment: 0,
        evaluatedAt,
      };
    }

    const energyRatio = avgPlayerSpeed / Math.max(win.coachEnergy, 0.45);
    const energyScore =
      energyRatio > 3.5
        ? Math.max(0.3, 1 - (energyRatio - 3.5) * 0.22)
        : Math.min(1, energyRatio);

    // Pesos: 55% pose dos braços + 30% ritmo/energia + 15% direção geral
    let combined = bestPoseSim * 0.55 + energyScore * 0.30 + bestDirSim * 0.15;
    // Bloqueia chacoalhar aleatório sem postura mínima compatível
    if (bestPoseSim < 0.32) {
      combined = Math.min(combined, 0.36);
    }

    const confidence = clamp01(combined);
    const rating = ratingFromConfidence(confidence);
    const points = RATING_POINTS[rating];
    const goldBonus =
      win.isGold && (rating === "PERFECT" || rating === "SUPER")
        ? GOLD_MOVE_BONUS
        : 0;

    return {
      moveId: win.id,
      moveName: win.name,
      rating,
      points,
      goldBonus,
      totalAwarded: points + goldBonus,
      isGoldMove: win.isGold,
      energyRatio: Number(energyRatio.toFixed(2)),
      directionAlignment: Number(clamp01(bestDirSim).toFixed(2)),
      evaluatedAt,
    };
  }

  private scoreMobileWindow(
    win: PoseTrackWindow,
    evaluatedAt: number
  ): EvaluationResult {
    const samples = this.buffer.filter(
      (s) =>
        s.ts >= win.startMs - this.latencyPaddingMs &&
        s.ts <= win.endMs + this.latencyPaddingMs
    );

    if (samples.length < 2) {
      return {
        moveId: win.id,
        moveName: win.name,
        rating: "X",
        points: RATING_POINTS.X,
        goldBonus: 0,
        totalAwarded: 0,
        isGoldMove: win.isGold,
        energyRatio: 0,
        directionAlignment: 0,
        evaluatedAt,
      };
    }

    let sumSq = 0;
    let peakMag = 0;
    let peakSample = samples[0];
    for (const s of samples) {
      sumSq += s.magnitude * s.magnitude;
      if (s.magnitude > peakMag) {
        peakMag = s.magnitude;
        peakSample = s;
      }
    }
    const rmsEnergy = Math.sqrt(sumSq / samples.length);
    const effectiveEnergy = rmsEnergy * 0.65 + peakMag * 0.35;
    const energyRatio =
      win.mobileTargetEnergy > 0
        ? effectiveEnergy / win.mobileTargetEnergy
        : 0;

    if (effectiveEnergy < win.mobileMinEnergy) {
      return {
        moveId: win.id,
        moveName: win.name,
        rating: "X",
        points: RATING_POINTS.X,
        goldBonus: 0,
        totalAwarded: 0,
        isGoldMove: win.isGold,
        energyRatio: Number(energyRatio.toFixed(2)),
        directionAlignment: 0,
        evaluatedAt,
      };
    }

    const sampleVec2: Vec2 = [peakSample.x, -peakSample.y];
    const sn = norm2(sampleVec2);
    const mn = norm2(win.mobileDir);
    let dirAlignment = 0.55;
    if (sn > 0.2 && mn > 0.1) {
      const c = dot2(sampleVec2, win.mobileDir) / (sn * mn);
      dirAlignment = c < 0 ? Math.max(-0.3, c * 0.35) : c;
    }

    const energyScore =
      energyRatio > 3.2
        ? Math.max(0.35, 1 - (energyRatio - 3.2) * 0.2)
        : Math.min(1, energyRatio);

    const confidence = clamp01(energyScore * 0.65 + dirAlignment * 0.35);
    const rating = ratingFromConfidence(confidence);
    const points = RATING_POINTS[rating];
    const goldBonus =
      win.isGold && (rating === "PERFECT" || rating === "SUPER")
        ? GOLD_MOVE_BONUS
        : 0;

    return {
      moveId: win.id,
      moveName: win.name,
      rating,
      points,
      goldBonus,
      totalAwarded: points + goldBonus,
      isGoldMove: win.isGold,
      energyRatio: Number(energyRatio.toFixed(2)),
      directionAlignment: Number(clamp01(dirAlignment).toFixed(2)),
      evaluatedAt,
    };
  }

  private scoreFallbackCurve(
    curve: UbiArtMoveSpaceCurve,
    evaluatedAt: number
  ): EvaluationResult {
    const samples = this.buffer.filter(
      (s) =>
        s.ts >= curve.startMs - this.latencyPaddingMs &&
        s.ts <= curve.endMs + this.latencyPaddingMs
    );

    if (samples.length < 2) {
      return {
        moveId: curve.id,
        moveName: curve.name,
        rating: "X",
        points: RATING_POINTS.X,
        goldBonus: 0,
        totalAwarded: 0,
        isGoldMove: Boolean(curve.isGoldMove),
        energyRatio: 0,
        directionAlignment: 0,
        evaluatedAt,
      };
    }

    let sumSq = 0;
    let peakMag = 0;
    let peakSample = samples[0];
    for (const s of samples) {
      sumSq += s.magnitude * s.magnitude;
      if (s.magnitude > peakMag) {
        peakMag = s.magnitude;
        peakSample = s;
      }
    }
    const rmsEnergy = Math.sqrt(sumSq / samples.length);
    const effectiveEnergy = rmsEnergy * 0.65 + peakMag * 0.35;
    const energyRatio =
      curve.targetEnergy > 0 ? effectiveEnergy / curve.targetEnergy : 0;

    // Gate anti-parado mesmo no modo fallback sem pose_track
    const strictMinEnergy = Math.max(curve.minEnergy * 1.15, 1.9);
    if (effectiveEnergy < strictMinEnergy) {
      return {
        moveId: curve.id,
        moveName: curve.name,
        rating: "X",
        points: RATING_POINTS.X,
        goldBonus: 0,
        totalAwarded: 0,
        isGoldMove: Boolean(curve.isGoldMove),
        energyRatio: Number(energyRatio.toFixed(2)),
        directionAlignment: 0,
        evaluatedAt,
      };
    }

    const expNorm = norm(curve.expectedDirection);
    const peakNorm = norm(peakSample);
    let directionAlignment = 0.45;
    if (expNorm > 0.01 && peakNorm > 0.2) {
      const rawCos =
        dot(peakSample, curve.expectedDirection) / (peakNorm * expNorm);
      directionAlignment = rawCos < 0 ? rawCos * 0.4 : rawCos;
    }

    const confidence = clamp01(
      Math.min(1, energyRatio) * 0.65 + directionAlignment * 0.35
    );
    const rating = ratingFromConfidence(confidence);
    const points = RATING_POINTS[rating];
    const isGold = Boolean(curve.isGoldMove);
    const goldBonus =
      isGold && (rating === "PERFECT" || rating === "SUPER")
        ? GOLD_MOVE_BONUS
        : 0;

    return {
      moveId: curve.id,
      moveName: curve.name,
      rating,
      points,
      goldBonus,
      totalAwarded: points + goldBonus,
      isGoldMove: isGold,
      energyRatio: Number(energyRatio.toFixed(2)),
      directionAlignment: Number(clamp01(directionAlignment).toFixed(2)),
      evaluatedAt,
    };
  }
}
