"use client";

import type { UbiArtPictogram } from "@/lib/dance-engine/types";

interface PictogramRailProps {
  pictograms: UbiArtPictogram[];
  currentTimeMs: number;
  bpm: number;
  accentColor: string;
}

/**
 * Esteira oficial de pictogramas (canto inferior direito):
 * Linha de batida luminosa pulsando no BPM e pictogramas reais deslizando
 * da direita para a esquerda em 60fps via GPU (`translate3d`).
 */
export function PictogramRail({
  pictograms,
  currentTimeMs,
  bpm,
  accentColor,
}: PictogramRailProps) {
  const lookaheadMs = 3400;
  const pastGraceMs = 360;

  const beatMs = 60000 / Math.max(60, bpm);
  const beatPhase = (currentTimeMs % beatMs) / beatMs;
  const beatPulse = 1 + Math.pow(1 - beatPhase, 3) * 0.14;

  const visible = pictograms.filter(
    (p) =>
      p.timeMs >= currentTimeMs - pastGraceMs &&
      p.timeMs <= currentTimeMs + lookaheadMs
  );

  if (pictograms.length === 0) {
    return (
      <div className="pointer-events-none flex items-center gap-2.5 rounded-full border border-white/30 bg-black/50 px-4 py-2 backdrop-blur-md">
        <div
          className="h-3.5 w-3.5 rounded-full"
          style={{
            backgroundColor: accentColor,
            transform: `scale(${beatPulse})`,
            boxShadow: `0 0 16px ${accentColor}`,
          }}
        />
        <span className="font-mono-num text-xs font-extrabold text-white">
          {bpm} BPM · LIVE
        </span>
      </div>
    );
  }

  return (
    <div className="pointer-events-none relative h-28 w-80 overflow-hidden sm:w-[430px]">
      {/* Linha de batida luminosa horizontal no rodapé da esteira */}
      <div
        className="absolute bottom-2 left-2 right-0 h-1 rounded-full opacity-75"
        style={{
          background: `linear-gradient(90deg, #FFFFFF, ${accentColor}, transparent)`,
          boxShadow: `0 0 14px ${accentColor}`,
        }}
      />

      {/* Alvo luminoso pulsante no BPM (esquerda da esteira) */}
      <div
        className="absolute bottom-3 left-3 top-2 z-10 w-20 rounded-2xl border-2"
        style={{
          borderColor: "#FFFFFF",
          backgroundColor: `${accentColor}30`,
          boxShadow: `0 0 28px ${accentColor}`,
          transform: `scale(${beatPulse})`,
        }}
      >
        <div
          className="absolute inset-x-1 -bottom-2 h-2 rounded-full"
          style={{ backgroundColor: "#FFFFFF", boxShadow: `0 0 12px #FFFFFF` }}
        />
      </div>

      {/* Pictogramas deslizando da direita para a esquerda */}
      {visible.map((picto) => {
        const deltaMs = picto.timeMs - currentTimeMs;
        const progress = Math.max(-0.12, Math.min(1, deltaMs / lookaheadMs));
        const translateX = 14 + progress * 340;
        const isHit = Math.abs(deltaMs) < 170;

        return (
          <div
            key={picto.id}
            className="absolute top-2 flex h-20 w-20 items-center justify-center rounded-2xl will-change-transform"
            style={{
              transform: `translate3d(${translateX}px, 0, 0) scale(${
                isHit ? 1.18 : 0.96
              })`,
              opacity: deltaMs < -180 ? 0.15 : 1,
              filter: isHit
                ? `drop-shadow(0 0 18px ${
                    picto.isGoldMove ? "#FFD426" : "#FFFFFF"
                  })`
                : `drop-shadow(0 4px 10px rgba(0,0,0,0.65))`,
            }}
          >
            {picto.imageUrl ? (
              <img
                src={picto.imageUrl}
                alt={picto.name}
                loading="eager"
                className="h-20 w-20 object-contain"
              />
            ) : (
              <div
                className="flex h-16 w-16 items-center justify-center rounded-2xl border-2 border-white/70 bg-black/50 text-[10px] font-black text-white"
              >
                {picto.name}
              </div>
            )}

            {picto.isGoldMove && (
              <span className="absolute -top-1 rounded-full bg-[#FFD426] px-2 py-0.5 text-[9px] font-black uppercase text-[#10142A] shadow">
                GOLD
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
