export interface NtpSample {
  offsetMs: number;
  rttMs: number;
}

export interface DriftCorrection {
  action: "none" | "nudge" | "seek";
  driftMs: number;
  targetPlaybackRate: number;
}

/**
 * Fórmula clássica de NTP:
 * - t0: envio do ping pelo cliente (relógio local do cliente)
 * - t1: recebimento do ping pelo host (relógio do host)
 * - t2: envio do pong pelo host (relógio do host)
 * - t3: recebimento do pong pelo cliente (relógio local do cliente)
 *
 * offset = ((t1 - t0) + (t2 - t3)) / 2
 * rtt    = (t3 - t0) - (t2 - t1)
 */
export function computeNtpSample(
  t0: number,
  t1: number,
  t2: number,
  t3: number
): NtpSample {
  const rttMs = Math.max(0, t3 - t0 - (t2 - t1));
  const offsetMs = (t1 - t0 + (t2 - t3)) / 2;
  return { offsetMs, rttMs };
}

/**
 * Seleciona a melhor estimativa de offset descartando amostras com RTT elevado
 * (usa a mediana dos 50% melhores RTTs).
 */
export function selectBestOffset(samples: NtpSample[]): {
  offsetMs: number;
  rttMs: number;
} {
  if (samples.length === 0) {
    return { offsetMs: 0, rttMs: 0 };
  }

  const sortedByRtt = [...samples].sort((a, b) => a.rttMs - b.rttMs);
  const keepCount = Math.max(1, Math.ceil(sortedByRtt.length / 2));
  const best = sortedByRtt.slice(0, keepCount);

  const sortedOffsets = [...best].sort((a, b) => a.offsetMs - b.offsetMs);
  const mid = Math.floor(sortedOffsets.length / 2);
  const medianOffset =
    sortedOffsets.length % 2 === 0
      ? (sortedOffsets[mid - 1].offsetMs + sortedOffsets[mid].offsetMs) / 2
      : sortedOffsets[mid].offsetMs;

  return {
    offsetMs: Math.round(medianOffset),
    rttMs: Math.round(best[0].rttMs),
  };
}

/**
 * Calcula correção de drift para o elemento <video>:
 * - |drift| > 150ms -> hard seek imediato para o tempo esperado
 * - 40ms < |drift| <= 150ms -> nudge suave de playbackRate (0.96 ou 1.04)
 * - <= 40ms -> playbackRate 1.0 normal
 */
export function computeDriftCorrection(
  expectedSec: number,
  actualSec: number
): DriftCorrection {
  const driftMs = (expectedSec - actualSec) * 1000;
  const absDrift = Math.abs(driftMs);

  if (absDrift > 150) {
    return {
      action: "seek",
      driftMs: Math.round(driftMs),
      targetPlaybackRate: 1.0,
    };
  }

  if (absDrift > 40) {
    return {
      action: "nudge",
      driftMs: Math.round(driftMs),
      targetPlaybackRate: driftMs > 0 ? 1.04 : 0.96,
    };
  }

  return {
    action: "none",
    driftMs: Math.round(driftMs),
    targetPlaybackRate: 1.0,
  };
}
