"use client";

import type { KaraokeLine } from "@/lib/dance-engine/types";

interface KaraokeOverlayProps {
  lyrics: KaraokeLine[];
  currentTimeMs: number;
  accentColor: string;
}

/**
 * Letra sincronizada (KaraokeClip) estilizada no canto inferior esquerdo,
 * com preenchimento progressivo e contorno legível sobre qualquer vídeo.
 */
export function KaraokeOverlay({
  lyrics,
  currentTimeMs,
  accentColor,
}: KaraokeOverlayProps) {
  if (lyrics.length === 0) return null;

  const activeIdx = lyrics.findIndex(
    (line) =>
      currentTimeMs >= line.startMs - 500 && currentTimeMs <= line.endMs + 450
  );

  const upcomingIdx =
    activeIdx === -1
      ? lyrics.findIndex(
          (line) =>
            line.startMs > currentTimeMs &&
            line.startMs - currentTimeMs <= 2500
        )
      : activeIdx;

  if (upcomingIdx === -1) return null;

  const activeLine = lyrics[upcomingIdx];
  const nextLine = lyrics[upcomingIdx + 1];

  return (
    <div className="pointer-events-none max-w-lg space-y-1 rounded-2xl bg-black/45 px-4 py-2.5 backdrop-blur-sm">
      <p className="font-display text-lg font-black leading-snug tracking-tight sm:text-xl">
        {activeLine.tokens.map((tok, i) => {
          const isPast = currentTimeMs >= tok.endMs;
          const isCurrent =
            currentTimeMs >= tok.startMs && currentTimeMs < tok.endMs;
          return (
            <span
              key={`${tok.startMs}-${i}`}
              className="transition-colors duration-75"
              style={{
                color: isPast || isCurrent ? accentColor : "#FFFFFF",
                textShadow: isCurrent
                  ? `0 0 16px ${accentColor}, 0 2px 6px rgba(0,0,0,0.95)`
                  : "0 2px 6px rgba(0,0,0,0.95)",
              }}
            >
              {tok.text}
            </span>
          );
        })}
      </p>

      {nextLine && nextLine.startMs - activeLine.endMs < 5000 && (
        <p className="truncate text-xs font-bold text-white/75 drop-shadow">
          {nextLine.tokens.map((t) => t.text).join("")}
        </p>
      )}
    </div>
  );
}
