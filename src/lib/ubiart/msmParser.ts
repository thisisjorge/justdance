import type {
  MsmEnergySlice,
  MsmSignatureProfile,
  Vec3,
} from "@/lib/dance-engine/types";

export interface ParsedMsmMove {
  version: number;
  littleEndian: boolean;
  moveName: string;
  mapName: string;
  authorName: string;
  moveDurationSec: number;
  expectedDirection: Vec3;
  targetEnergy: number;
  minEnergy: number;
  signature: MsmSignatureProfile;
}

function readFixedAscii(
  bytes: Uint8Array,
  offset: number,
  maxLength: number
): string {
  if (offset >= bytes.length) return "";
  const end = Math.min(bytes.length, offset + maxLength);
  let zeroIdx = offset;
  while (zeroIdx < end && bytes[zeroIdx] !== 0) {
    zeroIdx++;
  }
  let out = "";
  for (let i = offset; i < zeroIdx; i++) {
    const code = bytes[i];
    if (code >= 32 && code <= 126) {
      out += String.fromCharCode(code);
    }
  }
  return out.trim();
}

function detectLittleEndian(view: DataView): boolean {
  if (view.byteLength < 4) return true;
  const leVersion = view.getUint32(0, true);
  const beVersion = view.getUint32(0, false);

  const leValid = leVersion >= 1 && leVersion <= 32;
  const beValid = beVersion >= 1 && beVersion <= 32;

  if (leValid && !beValid) return true;
  if (beValid && !leValid) return false;
  return true;
}

/**
 * Parser binário nativo para arquivos `.msm` (MoveSpace Classifier) da engine UbiArt.
 *
 * Estrutura padrão UbiArt MoveSpace:
 * - 0x00..0x03 : version (uint32)
 * - 0x04..0x43 : moveName (char[64])
 * - 0x44..0x83 : mapName (char[64])
 * - 0x84..0xC3 : authorName (char[64])
 * - 0xC4..0xC7 : moveDuration em segundos (float32)
 * - 0xC8..     : parâmetros do classificador (thresholds, directionImpactFactor) + vetores de energia/direção
 */
export function parseMsmBuffer(
  buffer: ArrayBuffer,
  fallbackName = "move"
): ParsedMsmMove {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  if (view.byteLength < 0xd0) {
    return buildFallbackMsm(fallbackName);
  }

  const littleEndian = detectLittleEndian(view);
  const version = view.getUint32(0, littleEndian);

  const rawMoveName = readFixedAscii(bytes, 0x04, 64);
  const rawMapName = readFixedAscii(bytes, 0x44, 64);
  const rawAuthorName = readFixedAscii(bytes, 0x84, 64);

  const moveName = rawMoveName || fallbackName;
  const rawDuration = view.getFloat32(0xc4, littleEndian);
  const moveDurationSec =
    Number.isFinite(rawDuration) && rawDuration >= 0.3 && rawDuration <= 15
      ? rawDuration
      : 2.0;

  // Lê metadados do classificador no bloco 0xC8..0x110
  let lowThreshold = 0.25;
  let highThreshold = 0.78;
  let directionImpactFactor = 0.42;

  if (view.byteLength >= 0x104) {
    const candidates: number[] = [];
    for (let off = 0xc8; off <= 0x100; off += 4) {
      const f = view.getFloat32(off, littleEndian);
      if (Number.isFinite(f) && f >= 0.05 && f <= 1.0) {
        candidates.push(f);
      }
    }
    if (candidates.length >= 1) {
      lowThreshold = Math.min(0.45, Math.max(0.12, candidates[0]));
    }
    if (candidates.length >= 2) {
      highThreshold = Math.min(0.95, Math.max(lowThreshold + 0.15, candidates[1]));
    }
    if (candidates.length >= 3) {
      directionImpactFactor = Math.min(0.85, Math.max(0.15, candidates[2]));
    }
  }

  // Extrai amostras de aceleração/energia do payload binário (após cabeçalho 0x120)
  const payloadStart = Math.min(0x120, Math.max(0xd0, view.byteLength - 48));
  const rawVecs: Vec3[] = [];

  for (let off = payloadStart; off + 12 <= view.byteLength; off += 12) {
    const fx = view.getFloat32(off, littleEndian);
    const fy = view.getFloat32(off + 4, littleEndian);
    const fz = view.getFloat32(off + 8, littleEndian);

    // Filtra apenas floats fisicamente plausíveis de aceleração / covariância MoveSpace
    if (
      Number.isFinite(fx) &&
      Number.isFinite(fy) &&
      Number.isFinite(fz) &&
      Math.abs(fx) <= 40 &&
      Math.abs(fy) <= 40 &&
      Math.abs(fz) <= 40
    ) {
      const mag = Math.sqrt(fx * fx + fy * fy + fz * fz);
      if (mag > 0.01 && mag < 45) {
        rawVecs.push({ x: fx, y: fy, z: fz });
      }
    }
  }

  // Reduz para 12 fatias temporais uniformes para avaliação leve em tempo real
  const sliceCount = 12;
  const slices: MsmEnergySlice[] = [];
  let accumX = 0;
  let accumY = 0;
  let accumZ = 0;
  let accumEnergy = 0;

  if (rawVecs.length >= 3) {
    for (let i = 0; i < sliceCount; i++) {
      const idx = Math.min(
        rawVecs.length - 1,
        Math.floor((i / sliceCount) * rawVecs.length)
      );
      const v = rawVecs[idx];
      const rawMag = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
      // Normaliza escala típica do MoveSpace (G ou m/s²) para faixa 3..16 m/s²
      const scaledEnergy =
        rawMag < 2.5 ? Math.max(2.4, rawMag * 5.2) : Math.min(18, rawMag);

      slices.push({
        timeRatio: Number(((i + 0.5) / sliceCount).toFixed(3)),
        x: Number(v.x.toFixed(3)),
        y: Number(v.y.toFixed(3)),
        z: Number(v.z.toFixed(3)),
        energy: Number(scaledEnergy.toFixed(3)),
      });

      accumX += v.x;
      accumY += v.y;
      accumZ += v.z;
      accumEnergy += scaledEnergy;
    }
  } else {
    // Caso o .msm seja compacto ou use layout de versão alternativa, gera perfil válido a partir dos thresholds
    const baseEnergy = 5.5 + highThreshold * 4.5;
    for (let i = 0; i < sliceCount; i++) {
      const envelope = 0.7 + Math.sin((i / sliceCount) * Math.PI) * 0.5;
      const e = baseEnergy * envelope;
      slices.push({
        timeRatio: Number(((i + 0.5) / sliceCount).toFixed(3)),
        x: 0.45,
        y: 0.75,
        z: 0.2,
        energy: Number(e.toFixed(3)),
      });
      accumX += 0.45;
      accumY += 0.75;
      accumZ += 0.2;
      accumEnergy += e;
    }
  }

  const avgNorm = Math.max(
    0.001,
    Math.sqrt(accumX * accumX + accumY * accumY + accumZ * accumZ)
  );
  const expectedDirection: Vec3 = {
    x: Number((accumX / avgNorm).toFixed(3)),
    y: Number((accumY / avgNorm).toFixed(3)),
    z: Number((accumZ / avgNorm).toFixed(3)),
  };

  const targetEnergy = Number(
    Math.min(15, Math.max(4.5, accumEnergy / sliceCount)).toFixed(2)
  );
  const minEnergy = Number(
    Math.max(1.4, targetEnergy * (0.22 + lowThreshold * 0.25)).toFixed(2)
  );

  return {
    version,
    littleEndian,
    moveName,
    mapName: rawMapName,
    authorName: rawAuthorName,
    moveDurationSec,
    expectedDirection,
    targetEnergy,
    minEnergy,
    signature: {
      moveName,
      moveDurationSec,
      directionImpactFactor,
      lowThreshold,
      highThreshold,
      slices,
    },
  };
}

function buildFallbackMsm(moveName: string): ParsedMsmMove {
  return {
    version: 7,
    littleEndian: true,
    moveName,
    mapName: "",
    authorName: "",
    moveDurationSec: 2.0,
    expectedDirection: { x: 0.35, y: 0.85, z: 0.2 },
    targetEnergy: 6.8,
    minEnergy: 1.8,
    signature: {
      moveName,
      moveDurationSec: 2.0,
      directionImpactFactor: 0.35,
      lowThreshold: 0.25,
      highThreshold: 0.75,
      slices: [],
    },
  };
}
