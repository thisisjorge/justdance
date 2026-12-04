import type { MotionSample, PlayerPoseFrame, Vec2, Vec3 } from "./types";

export interface PoseLandmarkLike {
  x: number;
  y: number;
  z: number;
  visibility?: number;
}

/**
 * Índices oficiais do MediaPipe Pose Landmarker (BlazePose 33 pontos).
 */
export const POSE_LANDMARK_INDEX = {
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
} as const;

const MIN_VIS_TORSO = 0.25;
const MIN_VIS_LIMB = 0.30;
/** Zona morta de ruído de micro-jitter do BlazePose quando o usuário está parado */
const STILLNESS_NOISE_FLOOR = 0.14;

function distance3D(a: Vec3, b: Vec3): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

function unit2D(ax: number, ay: number, bx: number, by: number): Vec2 {
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy);
  if (len < 1e-5) return [0, 0];
  return [Number((dx / len).toFixed(3)), Number((dy / len).toFixed(3))];
}

function angleDiff2D(a: Vec2, b: Vec2): number {
  const na = Math.hypot(a[0], a[1]);
  const nb = Math.hypot(b[0], b[1]);
  if (na < 0.2 || nb < 0.2) return 0;
  const c = Math.max(-1, Math.min(1, (a[0] * b[0] + a[1] * b[1]) / (na * nb)));
  return Math.acos(c);
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export interface NormalizerFrameOutput {
  motionSample: MotionSample | null;
  poseFrame: PlayerPoseFrame;
}

/**
 * Normalizador Híbrido (Acelerômetro Virtual + Esqueleto Espelhado 2D):
 *
 * - Extrai vetores unitários normalizados no mesmo espaço geométrico de `pose_track.json`,
 *   espelhando o eixo X para casar exatamente com o preview espelhado frente ao coach:
 *     lu/lf = braço esquerdo na tela (jogador anatômico 11->13->15 espelhado)
 *     ru/rf = braço direito na tela (jogador anatômico 12->14->16 espelhado)
 * - Filtra micro-jitter para que mão/corpo parado resulte em speed ≈ 0.
 */
export class WebcamAccelerationNormalizer {
  private prevPos: Vec3 | null = null;
  private prevVel: Vec3 | null = null;
  private prevAcc: Vec3 = { x: 0, y: 0, z: 0 };
  private prevTimestampMs: number | null = null;

  private prevScreenLPos: Vec2 | null = null;
  private prevScreenRPos: Vec2 | null = null;
  private prevPoseVecs: { lu: Vec2; lf: Vec2; ru: Vec2; rf: Vec2 } | null = null;
  private prevPoseTsMs: number | null = null;

  private readonly posAlpha = 0.45;
  private readonly poseWristAlpha = 0.5;
  private readonly accAlpha = 0.5;
  private readonly accelScale = 0.92;
  private readonly maxAccelClamp = 38;

  public reset(): void {
    this.prevPos = null;
    this.prevVel = null;
    this.prevAcc = { x: 0, y: 0, z: 0 };
    this.prevTimestampMs = null;

    this.prevScreenLPos = null;
    this.prevScreenRPos = null;
    this.prevPoseVecs = null;
    this.prevPoseTsMs = null;
  }

  public static emptyPoseFrame(ts: number): PlayerPoseFrame {
    return {
      ts,
      valid: false,
      lu: [0, 0],
      lf: [0, 0],
      ru: [0, 0],
      rf: [0, 0],
      tt: [0, -1],
      lv: [0, 0],
      rv: [0, 0],
      speed: 0,
      vis: [0, 0],
    };
  }

  public updateFull(
    landmarks: PoseLandmarkLike[],
    timestampMs: number,
    aspectRatio = 4 / 3
  ): NormalizerFrameOutput {
    const aspect = aspectRatio > 0.2 ? aspectRatio : 4 / 3;
    const ls = landmarks[POSE_LANDMARK_INDEX.LEFT_SHOULDER];
    const rs = landmarks[POSE_LANDMARK_INDEX.RIGHT_SHOULDER];
    const le = landmarks[POSE_LANDMARK_INDEX.LEFT_ELBOW];
    const re = landmarks[POSE_LANDMARK_INDEX.RIGHT_ELBOW];
    const lw = landmarks[POSE_LANDMARK_INDEX.LEFT_WRIST];
    const rw = landmarks[POSE_LANDMARK_INDEX.RIGHT_WRIST];
    const lh = landmarks[POSE_LANDMARK_INDEX.LEFT_HIP];
    const rh = landmarks[POSE_LANDMARK_INDEX.RIGHT_HIP];

    const poseFrame = this.computePoseFrame(
      { ls, rs, le, re, lw, rw, lh, rh },
      timestampMs,
      aspect
    );
    const motionSample = this.computeMotionSample(
      { ls, rs, rw, lh, rh },
      timestampMs
    );

    return { motionSample, poseFrame };
  }

  public update(
    landmarks: PoseLandmarkLike[],
    timestampMs: number,
    aspectRatio = 4 / 3
  ): MotionSample | null {
    return this.updateFull(landmarks, timestampMs, aspectRatio).motionSample;
  }

  private computePoseFrame(
    pts: {
      ls?: PoseLandmarkLike;
      rs?: PoseLandmarkLike;
      le?: PoseLandmarkLike;
      re?: PoseLandmarkLike;
      lw?: PoseLandmarkLike;
      rw?: PoseLandmarkLike;
      lh?: PoseLandmarkLike;
      rh?: PoseLandmarkLike;
    },
    timestampMs: number,
    aspect: number
  ): PlayerPoseFrame {
    const { ls, rs, le, re, lw, rw, lh, rh } = pts;
    if (!ls || !rs || !le || !re || !lw || !rw || !lh || !rh) {
      this.prevScreenLPos = null;
      this.prevScreenRPos = null;
      this.prevPoseVecs = null;
      this.prevPoseTsMs = timestampMs;
      return WebcamAccelerationNormalizer.emptyPoseFrame(timestampMs);
    }

    const vis = (lm: PoseLandmarkLike) => lm.visibility ?? 1;
    // Fallback para Webcam de Mesa (Meio Corpo): exige apenas os ombros (11 e 12).
    // Se os quadris (23/24) não estiverem visíveis, normaliza pela largura dos ombros!
    const shouldersOk =
      vis(ls) >= MIN_VIS_TORSO && vis(rs) >= MIN_VIS_TORSO;
    const hipsVisible = vis(lh) >= 0.25 && vis(rh) >= 0.25;

    // No preview espelhado (-scale-x-100):
    // Lado esquerdo da tela = braço anatômico ESQUERDO do jogador (11->13->15)
    // Lado direito da tela = braço anatômico DIREITO do jogador (12->14->16)
    const visL =
      vis(ls) >= MIN_VIS_LIMB &&
      vis(le) >= MIN_VIS_LIMB &&
      vis(lw) >= MIN_VIS_LIMB
        ? 1
        : 0;
    const visR =
      vis(rs) >= MIN_VIS_LIMB &&
      vis(re) >= MIN_VIS_LIMB &&
      vis(rw) >= MIN_VIS_LIMB
        ? 1
        : 0;

    if (!shouldersOk || (visL === 0 && visR === 0)) {
      this.prevScreenLPos = null;
      this.prevScreenRPos = null;
      this.prevPoseVecs = null;
      this.prevPoseTsMs = timestampMs;
      return WebcamAccelerationNormalizer.emptyPoseFrame(timestampMs);
    }

    const mx = (lm: PoseLandmarkLike) => (1 - lm.x) * aspect;
    const my = (lm: PoseLandmarkLike) => lm.y;

    const lsX = mx(ls);
    const lsY = my(ls);
    const rsX = mx(rs);
    const rsY = my(rs);
    const leX = mx(le);
    const leY = my(le);
    const reX = mx(re);
    const reY = my(re);
    const lwX = mx(lw);
    const lwY = my(lw);
    const rwX = mx(rw);
    const rwY = my(rw);

    const scX = (lsX + rsX) * 0.5;
    const scY = (lsY + rsY) * 0.5;
    const shoulderWidth = Math.max(Math.hypot(lsX - rsX, lsY - rsY), 0.06);

    let torsoLen: number;
    let tt: Vec2;
    if (hipsVisible) {
      const hcX = (mx(lh) + mx(rh)) * 0.5;
      const hcY = (my(lh) + my(rh)) * 0.5;
      torsoLen = Math.max(Math.hypot(scX - hcX, scY - hcY), shoulderWidth * 1.15, 0.08);
      tt = unit2D(hcX, hcY, scX, scY);
    } else {
      // Modo Meio Corpo (Webcam de mesa): estima tronco a partir da largura dos ombros
      torsoLen = Math.max(shoulderWidth * 1.45, 0.08);
      // Inclinação perpendicular à linha dos ombros apontando para cima
      const sDx = rsX - lsX;
      const sDy = rsY - lsY;
      tt = unit2D(0, 0, sDy, -Math.abs(sDx) - 0.01);
    }

    const lu = unit2D(lsX, lsY, leX, leY);
    const lf = unit2D(leX, leY, lwX, lwY);
    const ru = unit2D(rsX, rsY, reX, reY);
    const rf = unit2D(reX, reY, rwX, rwY);

    const rawLPos: Vec2 = [(lwX - scX) / torsoLen, (lwY - scY) / torsoLen];
    const rawRPos: Vec2 = [(rwX - scX) / torsoLen, (rwY - scY) / torsoLen];

    const curLPos: Vec2 = this.prevScreenLPos
      ? [
          this.prevScreenLPos[0] +
            this.poseWristAlpha * (rawLPos[0] - this.prevScreenLPos[0]),
          this.prevScreenLPos[1] +
            this.poseWristAlpha * (rawLPos[1] - this.prevScreenLPos[1]),
        ]
      : rawLPos;

    const curRPos: Vec2 = this.prevScreenRPos
      ? [
          this.prevScreenRPos[0] +
            this.poseWristAlpha * (rawRPos[0] - this.prevScreenRPos[0]),
          this.prevScreenRPos[1] +
            this.poseWristAlpha * (rawRPos[1] - this.prevScreenRPos[1]),
        ]
      : rawRPos;

    let lv: Vec2 = [0, 0];
    let rv: Vec2 = [0, 0];
    let angSpeed = 0;

    if (this.prevPoseTsMs !== null) {
      const dtMs = timestampMs - this.prevPoseTsMs;
      if (dtMs >= 16 && dtMs <= 350) {
        const dtSec = dtMs / 1000;
        if (this.prevScreenLPos && visL) {
          lv = [
            Number(clamp((curLPos[0] - this.prevScreenLPos[0]) / dtSec, -14, 14).toFixed(3)),
            Number(clamp((curLPos[1] - this.prevScreenLPos[1]) / dtSec, -14, 14).toFixed(3)),
          ];
        }
        if (this.prevScreenRPos && visR) {
          rv = [
            Number(clamp((curRPos[0] - this.prevScreenRPos[0]) / dtSec, -14, 14).toFixed(3)),
            Number(clamp((curRPos[1] - this.prevScreenRPos[1]) / dtSec, -14, 14).toFixed(3)),
          ];
        }
        if (this.prevPoseVecs) {
          let angSum = 0;
          if (visL) {
            angSum +=
              angleDiff2D(lu, this.prevPoseVecs.lu) +
              angleDiff2D(lf, this.prevPoseVecs.lf);
          }
          if (visR) {
            angSum +=
              angleDiff2D(ru, this.prevPoseVecs.ru) +
              angleDiff2D(rf, this.prevPoseVecs.rf);
          }
          angSpeed = angSum / dtSec;
        }
      }
    }

    const wristSpeed = Math.hypot(lv[0], lv[1]) + Math.hypot(rv[0], rv[1]);
    const rawSpeed = wristSpeed * 0.65 + angSpeed * 0.35;
    const speed =
      rawSpeed < STILLNESS_NOISE_FLOOR
        ? 0
        : Number((rawSpeed - STILLNESS_NOISE_FLOOR).toFixed(3));

    this.prevScreenLPos = visL ? curLPos : null;
    this.prevScreenRPos = visR ? curRPos : null;
    this.prevPoseVecs = { lu, lf, ru, rf };
    this.prevPoseTsMs = timestampMs;

    return {
      ts: timestampMs,
      valid: true,
      lu,
      lf,
      ru,
      rf,
      tt,
      lv,
      rv,
      speed,
      vis: [visL, visR],
    };
  }

  private computeMotionSample(
    pts: {
      ls?: PoseLandmarkLike;
      rs?: PoseLandmarkLike;
      rw?: PoseLandmarkLike;
      lh?: PoseLandmarkLike;
      rh?: PoseLandmarkLike;
    },
    timestampMs: number
  ): MotionSample | null {
    const {
      ls: leftShoulder,
      rs: rightShoulder,
      rw: rightWrist,
      lh: leftHip,
      rh: rightHip,
    } = pts;

    if (!leftShoulder || !rightShoulder || !rightWrist) {
      return null;
    }

    if ((rightWrist.visibility ?? 1) < 0.25) {
      return null;
    }

    const shoulderCenter: Vec3 = {
      x: (leftShoulder.x + rightShoulder.x) * 0.5,
      y: (leftShoulder.y + rightShoulder.y) * 0.5,
      z: (leftShoulder.z + rightShoulder.z) * 0.5,
    };

    const hipsOk =
      Boolean(leftHip && rightHip) &&
      (leftHip?.visibility ?? 0) >= 0.25 &&
      (rightHip?.visibility ?? 0) >= 0.25;

    let torsoLength: number;
    if (hipsOk && leftHip && rightHip) {
      const hipCenter: Vec3 = {
        x: (leftHip.x + rightHip.x) * 0.5,
        y: (leftHip.y + rightHip.y) * 0.5,
        z: (leftHip.z + rightHip.z) * 0.5,
      };
      torsoLength = Math.max(distance3D(shoulderCenter, hipCenter), 0.05);
    } else {
      torsoLength = Math.max(distance3D(leftShoulder, rightShoulder) * 1.45, 0.05);
    }

    const rawNormalizedPos: Vec3 = {
      x: -(rightWrist.x - shoulderCenter.x) / torsoLength,
      y: -(rightWrist.y - shoulderCenter.y) / torsoLength,
      z: -(rightWrist.z - shoulderCenter.z) / torsoLength,
    };

    if (this.prevPos === null || this.prevTimestampMs === null) {
      this.prevPos = rawNormalizedPos;
      this.prevVel = { x: 0, y: 0, z: 0 };
      this.prevTimestampMs = timestampMs;
      return {
        x: 0,
        y: 0,
        z: 0,
        magnitude: 0,
        ts: timestampMs,
        source: "webcam",
      };
    }

    const dtMs = timestampMs - this.prevTimestampMs;
    if (dtMs < 8) {
      return null;
    }
    if (dtMs > 250) {
      this.prevPos = rawNormalizedPos;
      this.prevVel = { x: 0, y: 0, z: 0 };
      this.prevTimestampMs = timestampMs;
      return {
        x: 0,
        y: 0,
        z: 0,
        magnitude: 0,
        ts: timestampMs,
        source: "webcam",
      };
    }

    const dtSec = dtMs / 1000;

    const smoothedPos: Vec3 = {
      x: this.prevPos.x + this.posAlpha * (rawNormalizedPos.x - this.prevPos.x),
      y: this.prevPos.y + this.posAlpha * (rawNormalizedPos.y - this.prevPos.y),
      z: this.prevPos.z + this.posAlpha * (rawNormalizedPos.z - this.prevPos.z),
    };

    const velocity: Vec3 = {
      x: (smoothedPos.x - this.prevPos.x) / dtSec,
      y: (smoothedPos.y - this.prevPos.y) / dtSec,
      z: (smoothedPos.z - this.prevPos.z) / dtSec,
    };

    const prevVel = this.prevVel ?? { x: 0, y: 0, z: 0 };

    const rawAccel: Vec3 = {
      x: ((velocity.x - prevVel.x) / dtSec) * this.accelScale,
      y: ((velocity.y - prevVel.y) / dtSec) * this.accelScale,
      z: ((velocity.z - prevVel.z) / dtSec) * this.accelScale,
    };

    const clampAccel = (val: number) =>
      Math.max(-this.maxAccelClamp, Math.min(this.maxAccelClamp, val));

    const filteredAccel: Vec3 = {
      x: clampAccel(
        this.prevAcc.x + this.accAlpha * (rawAccel.x - this.prevAcc.x)
      ),
      y: clampAccel(
        this.prevAcc.y + this.accAlpha * (rawAccel.y - this.prevAcc.y)
      ),
      z: clampAccel(
        this.prevAcc.z + this.accAlpha * (rawAccel.z - this.prevAcc.z)
      ),
    };

    this.prevPos = smoothedPos;
    this.prevVel = velocity;
    this.prevAcc = filteredAccel;
    this.prevTimestampMs = timestampMs;

    const magnitude = Math.sqrt(
      filteredAccel.x * filteredAccel.x +
        filteredAccel.y * filteredAccel.y +
        filteredAccel.z * filteredAccel.z
    );

    return {
      x: Number(filteredAccel.x.toFixed(3)),
      y: Number(filteredAccel.y.toFixed(3)),
      z: Number(filteredAccel.z.toFixed(3)),
      magnitude: Number(magnitude.toFixed(3)),
      ts: timestampMs,
      source: "webcam",
    };
  }
}
