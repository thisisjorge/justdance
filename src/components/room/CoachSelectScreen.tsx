"use client";

import {
  ArrowLeft,
  Camera,
  Eye,
  Play,
  Smartphone,
  Sparkles,
  UserCheck,
} from "lucide-react";
import type { RoomPlayer, UbiArtSong } from "@/lib/dance-engine/types";
import { soundEngine } from "@/lib/audio/sfx";

interface CoachSelectScreenProps {
  song: UbiArtSong;
  players: RoomPlayer[];
  localPlayerId: string | null;
  onSelectCoach: (coachIndex: number) => void;
  onBack: () => void;
  onStartCountdown: () => void;
}

const COACH_SLOT_ACCENTS = ["#00E5FF", "#FF2E88", "#A3FF12", "#FFD426"];

/**
 * Tela de Seleção de Coaches Real (Just Dance 2020–2022):
 * - Vídeo da música rodando borrado no fundo (sem duplicar capa estática)
 * - Slots individuais para cada coach da música
 * - Múltiplos jogadores (6+) podem escolher livremente qualquer coach (inclusive o mesmo)
 * - Dock inferior com todos os jogadores conectados e seus controles ativos
 */
export function CoachSelectScreen({
  song,
  players,
  localPlayerId,
  onSelectCoach,
  onBack,
  onStartCountdown,
}: CoachSelectScreenProps) {
  const coachCount = Math.max(1, song.coachCount);
  const coachSlots = Array.from({ length: coachCount }, (_, i) => i);
  const dancers = players.filter((p) => p.role !== "spectator");
  const localPlayer = players.find((p) => p.id === localPlayerId);

  return (
    <>
      {/* Fundo em vídeo real com blur cinematográfico */}
      <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#090B1A]">
        <video
          src={`${song.videoUrl}#t=26`}
          autoPlay
          loop
          muted
          playsInline
          className="h-full w-full scale-110 object-cover opacity-55 blur-xl"
        />
        <div
          className="absolute inset-0"
          style={{
            background: `radial-gradient(circle at 50% 35%, ${song.accentColor}40 0%, rgba(9,11,26,0.88) 72%)`,
          }}
        />
      </div>

      <div className="relative z-10 mx-auto flex w-full max-w-6xl flex-1 flex-col justify-between gap-6 py-4 text-white">
        {/* Topo */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              soundEngine.unlock();
              soundEngine.playMenuBack();
              onBack();
            }}
            className="flex items-center gap-2 rounded-full border border-white/25 bg-black/45 px-5 py-2.5 text-xs font-extrabold text-white backdrop-blur hover:border-white"
          >
            <ArrowLeft className="h-4 w-4" />
            Voltar ao Catálogo
          </button>

          <div className="text-center">
            <span className="text-[11px] font-black uppercase tracking-[0.25em] text-[#00E5FF]">
              Escolha Seu Coach · Até 6+ Jogadores
            </span>
            {song.secret && (
              <div className="mt-1 inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-[#FFD426] to-[#FF2E88] px-3 py-0.5 text-[10px] font-black uppercase tracking-wider text-[#090B1A] shadow">
                SECRET • BOSTOLOGIA
              </div>
            )}
            <h2 className="font-display text-2xl font-black italic sm:text-3xl">
              {song.title}{" "}
              <span className="font-normal text-white/70">· {song.artist}</span>
            </h2>
          </div>

          <span className="font-mono-num rounded-full border border-white/20 bg-black/45 px-4 py-2 text-xs font-bold backdrop-blur">
            {song.bpm} BPM · {song.difficulty}
          </span>
        </div>

        {/* Slots Selecionáveis dos Coaches */}
        <div
          className={`grid gap-4 ${
            coachCount === 1
              ? "mx-auto w-full max-w-xs grid-cols-1"
              : coachCount === 2
                ? "mx-auto w-full max-w-2xl grid-cols-2"
                : coachCount === 3
                  ? "grid-cols-1 sm:grid-cols-3"
                  : "grid-cols-2 sm:grid-cols-4"
          }`}
        >
          {coachSlots.map((idx) => {
            const slotAccent =
              COACH_SLOT_ACCENTS[idx % COACH_SLOT_ACCENTS.length];
            const isLocalSelected = (localPlayer?.coachIndex ?? 0) === idx;
            const assignedHere = dancers.filter(
              (p) => (p.coachIndex ?? 0) === idx
            );

            return (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  soundEngine.unlock();
                  soundEngine.playCoachSwitch();
                  onSelectCoach(idx);
                }}
                className={`group relative flex flex-col items-center justify-between overflow-hidden rounded-[28px] border-2 p-6 text-center backdrop-blur-xl transition-all ${
                  isLocalSelected
                    ? "scale-[1.03] bg-white/18 shadow-[0_0_40px_rgba(0,229,255,0.35)]"
                    : "border-white/20 bg-black/40 hover:border-white/50"
                }`}
                style={{
                  borderColor: isLocalSelected ? slotAccent : undefined,
                }}
              >
                <div
                  className="mb-3 flex h-20 w-20 items-center justify-center rounded-full border-4 text-white shadow-lg transition-transform group-hover:scale-105"
                  style={{
                    borderColor: slotAccent,
                    background: `radial-gradient(circle, ${slotAccent}55, transparent)`,
                  }}
                >
                  <UserCheck className="h-9 w-9" />
                </div>

                <div>
                  <span
                    className="font-display text-xl font-black italic"
                    style={{ color: slotAccent }}
                  >
                    COACH {idx + 1}
                  </span>
                  <p className="mt-1 text-xs font-semibold text-white/70">
                    {isLocalSelected
                      ? "Selecionado por você"
                      : "Clique para escolher"}
                  </p>
                </div>

                {/* Badges P1..P6+ de todos os jogadores neste coach */}
                <div className="mt-4 flex min-h-[28px] flex-wrap items-center justify-center gap-1.5">
                  {assignedHere.map((p, pIdx) => (
                    <span
                      key={p.id}
                      className="rounded-full px-2.5 py-0.5 text-[10px] font-black text-[#090B1A] shadow"
                      style={{ backgroundColor: p.color }}
                    >
                      P{p.slotNumber ?? pIdx + 1} · {p.nickname}
                    </span>
                  ))}
                </div>
              </button>
            );
          })}
        </div>

        {/* Dock Inferior com Todos os Jogadores Conectados (6+ Players + Espectadores) */}
        <div className="rounded-3xl border border-white/20 bg-black/50 p-4 backdrop-blur-xl">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-white/75">
            <span>
              Jogadores Prontos ({dancers.length} dançarinos ·{" "}
              {players.length - dancers.length} espectadores)
            </span>
            <span className="flex items-center gap-1 text-[#FFD426]">
              <Sparkles className="h-3.5 w-3.5" />
              Vários jogadores podem escolher o mesmo coach!
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            {players.map((p, idx) => {
              const pLabel =
                p.role === "spectator" ? "SPEC" : `P${p.slotNumber ?? idx + 1}`;
              return (
                <div
                  key={p.id}
                  className="flex items-center gap-2 rounded-2xl border-2 bg-white/10 px-3 py-1.5"
                  style={{ borderColor: p.color }}
                >
                  <span
                    className="flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-black text-[#090B1A]"
                    style={{ backgroundColor: p.color }}
                  >
                    {pLabel}
                  </span>
                  <span className="font-display text-xs font-black text-white">
                    {p.nickname}
                  </span>
                  <span className="text-white/70">
                    {p.role === "webcam" ? (
                      <Camera className="h-3.5 w-3.5" />
                    ) : p.role === "mobile" ? (
                      <Smartphone className="h-3.5 w-3.5" />
                    ) : (
                      <Eye className="h-3.5 w-3.5" />
                    )}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* CTA Cinematográfico */}
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => {
              soundEngine.unlock();
              soundEngine.stopMenuTheme();
              soundEngine.playMenuConfirm();
              onStartCountdown();
            }}
            className="-skew-x-12 rounded-2xl border-2 border-white/85 px-14 py-4 font-display text-2xl font-black italic text-white shadow-[0_18px_48px_rgba(255,46,136,0.5)] transition-transform hover:scale-105 active:scale-95"
            style={{
              background: `linear-gradient(95deg, ${song.accentColor}, ${
                song.secondaryColor ?? "#FF7A00"
              })`,
            }}
          >
            <span className="flex skew-x-12 items-center gap-3">
              <Play className="h-6 w-6 fill-white" />
              DANÇAR AGORA!
            </span>
          </button>
        </div>
      </div>
    </>
  );
}
