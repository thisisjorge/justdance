"use client";

import { useEffect, useState } from "react";
import {
  Crown,
  Star,
  RotateCcw,
  SkipForward,
  ArrowLeft,
  Trophy,
  Video,
  Flame,
} from "lucide-react";
import type {
  LeaderboardEntry,
  RoomPlayer,
  UbiArtSong,
} from "@/lib/dance-engine/types";
import { soundEngine } from "@/lib/audio/sfx";

interface PodiumModalProps {
  song: UbiArtSong;
  players: RoomPlayer[];
  sweatMode: boolean;
  clipMode: boolean;
  onToggleClipMode: () => void;
  onPlayAgain: () => void;
  onNextSong: () => void;
  onBackToMenu: () => void;
  fetchLeaderboard: (songId: string) => Promise<LeaderboardEntry[]>;
}

const CONFETTI_PIECES = Array.from({ length: 28 }, (_, i) => ({
  id: i,
  left: `${(i * 3.7) % 100}%`,
  delay: `${(i % 7) * 0.3}s`,
  color: ["#00E5FF", "#FF2E88", "#A3FF12", "#FFD426", "#FF7A00", "#A855F7"][
    i % 6
  ],
}));

export function PodiumModal({
  song,
  players,
  sweatMode,
  clipMode,
  onToggleClipMode,
  onPlayAgain,
  onNextSong,
  onBackToMenu,
  fetchLeaderboard,
}: PodiumModalProps) {
  const [records, setRecords] = useState<LeaderboardEntry[]>([]);
  const [loadingRecords, setLoadingRecords] = useState(true);
  const [revealedStars, setRevealedStars] = useState(0);

  const dancers = [...players]
    .filter((p) => p.role !== "spectator")
    .sort((a, b) => b.score - a.score);

  useEffect(() => {
    soundEngine.unlock();
    soundEngine.playPodiumFanfare();

    const timers: number[] = [];
    for (let s = 1; s <= 5; s++) {
      timers.push(
        window.setTimeout(() => {
          setRevealedStars(s);
          soundEngine.playStarEarned(s);
        }, s * 220)
      );
    }

    return () => {
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, []);

  useEffect(() => {
    let active = true;
    setLoadingRecords(true);
    fetchLeaderboard(song.id)
      .then((rows) => {
        if (active) setRecords(rows);
      })
      .finally(() => {
        if (active) setLoadingRecords(false);
      });
    return () => {
      active = false;
    };
  }, [song.id, fetchLeaderboard]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-[#070914]/90 p-4 backdrop-blur-xl">
      {/* Confetes */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        {CONFETTI_PIECES.map((c) => (
          <span
            key={c.id}
            className="animate-confetti absolute -top-4 h-3.5 w-2.5 rounded-xs"
            style={{
              left: c.left,
              animationDelay: c.delay,
              backgroundColor: c.color,
            }}
          />
        ))}
      </div>

      <div className="relative z-10 w-full max-w-5xl rounded-[32px] border border-white/20 bg-[#12162E]/95 p-6 text-white shadow-[0_32px_100px_rgba(0,0,0,0.7)] sm:p-8">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-[#FFD426] to-[#FF7A00] text-[#090B1A] shadow-lg">
              <Crown className="h-6 w-6" />
            </div>
            <div>
              <span className="text-[11px] font-black uppercase tracking-[0.2em] text-[#00E5FF]">
                Pódio Oficial · {dancers.length} Jogador
                {dancers.length === 1 ? "" : "es"}
              </span>
              <h2 className="font-display text-2xl font-black italic">
                {song.title}{" "}
                <span className="font-normal text-white/65">
                  · {song.artist}
                </span>
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              soundEngine.playMenuNavigate();
              onToggleClipMode();
            }}
            className={`flex items-center gap-1.5 rounded-full border px-4 py-2 text-xs font-bold transition ${
              clipMode
                ? "border-[#FF2E88] bg-[#FF2E88] text-white"
                : "border-white/20 bg-white/10 text-white hover:border-[#00E5FF]"
            }`}
          >
            <Video className="h-3.5 w-3.5" />
            {clipMode ? "Sair Modo Clip" : "Modo Clip"}
          </button>
        </div>

        <div className="grid gap-5 md:grid-cols-[1.3fr_0.7fr]">
          {/* Pódio 6+ Jogadores */}
          <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
            {dancers.length === 0 ? (
              <p className="rounded-2xl border border-white/10 bg-white/5 p-5 text-sm text-white/65">
                Nenhum dançarino ativo nesta rodada.
              </p>
            ) : (
              dancers.map((player, idx) => {
                const isWinner = idx === 0;
                const slotTag = `P${player.slotNumber ?? idx + 1}`;
                return (
                  <div
                    key={player.id}
                    className={`flex items-center justify-between rounded-2xl border-2 p-3.5 ${
                      isWinner
                        ? "border-[#FFD426] bg-[#FFD426]/12 shadow-[0_0_28px_rgba(255,212,38,0.22)]"
                        : "border-white/15 bg-white/5"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className="font-display flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl text-sm font-black text-[#090B1A] shadow"
                        style={{
                          backgroundColor: isWinner ? "#FFD426" : player.color,
                        }}
                      >
                        {isWinner ? (
                          <Crown className="h-5 w-5" />
                        ) : (
                          `#${idx + 1}`
                        )}
                      </div>

                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className="rounded px-1.5 py-0.2 text-[9px] font-black text-[#090B1A]"
                            style={{ backgroundColor: player.color }}
                          >
                            {slotTag}
                          </span>
                          <span className="font-display text-base font-black text-white">
                            {player.nickname}
                          </span>
                          {isWinner && (
                            <span className="rounded-full bg-[#FFD426] px-2 py-0.5 text-[9px] font-black text-[#090B1A]">
                              DANCER OF THE WEEK
                            </span>
                          )}
                          {player.isMegastar && (
                            <span className="rounded-full bg-[#FF2E88] px-2 py-0.5 text-[9px] font-black text-white">
                              MEGASTAR
                            </span>
                          )}
                        </div>

                        <div className="mt-1 flex flex-wrap items-center gap-2">
                          <div className="flex items-center gap-0.5">
                            {[1, 2, 3, 4, 5].map((starNum) => {
                              const filled =
                                player.stars >= starNum &&
                                revealedStars >= starNum;
                              return (
                                <Star
                                  key={starNum}
                                  className={`h-3.5 w-3.5 ${
                                    filled
                                      ? "animate-star-pop fill-[#FFD426] text-[#FFD426]"
                                      : "text-white/25"
                                  }`}
                                />
                              );
                            })}
                          </div>
                          <span className="text-[11px] font-semibold text-white/65">
                            {player.perfectCount} Perfect ·{" "}
                            {player.goldMovesHit} Gold
                          </span>
                          {sweatMode && (
                            <span className="font-mono-num flex items-center gap-0.5 text-[11px] font-bold text-[#A3FF12]">
                              <Flame className="h-3 w-3" />
                              {Math.round(player.caloriesBurned ?? 0)} kcal
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <span className="font-mono-num text-xl font-black text-white sm:text-2xl">
                      {player.score.toLocaleString("pt-BR")}
                    </span>
                  </div>
                );
              })
            )}
          </div>

          {/* Ranking Global da Música */}
          <div className="space-y-2.5">
            <h3 className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-white/70">
              <Trophy className="h-3.5 w-3.5 text-[#FFD426]" />
              Recordes da Música
            </h3>
            <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
              {loadingRecords ? (
                <p className="py-6 text-center text-xs text-white/50">
                  Carregando ranking...
                </p>
              ) : records.length === 0 ? (
                <p className="py-6 text-center text-xs text-white/55">
                  Conecte o Supabase para salvar e exibir o Hall da Fama global
                  entre amigos.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {records.slice(0, 6).map((rec, idx) => (
                    <div
                      key={rec.id}
                      className="flex items-center justify-between border-b border-white/10 pb-2 text-xs last:border-none last:pb-0"
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-mono-num font-black text-[#FF2E88]">
                          #{idx + 1}
                        </span>
                        <span className="font-bold text-white">
                          {rec.player_nickname}
                        </span>
                      </div>
                      <span className="font-mono-num font-black text-[#FFD426]">
                        {rec.score.toLocaleString("pt-BR")}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {!clipMode && (
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-5">
            <button
              type="button"
              onClick={() => {
                soundEngine.unlock();
                soundEngine.playMenuBack();
                onBackToMenu();
              }}
              className="flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-5 py-3 text-xs font-bold text-white hover:border-[#00E5FF]"
            >
              <ArrowLeft className="h-4 w-4" />
              Voltar ao Menu
            </button>

            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => {
                  soundEngine.unlock();
                  soundEngine.playMenuConfirm();
                  onPlayAgain();
                }}
                className="flex items-center gap-2 rounded-full border-2 border-[#00E5FF] bg-[#00E5FF]/15 px-6 py-3 font-display text-sm font-black italic text-[#00E5FF] hover:bg-[#00E5FF]/25"
              >
                <RotateCcw className="h-4 w-4" />
                DANÇAR NOVAMENTE
              </button>

              <button
                type="button"
                onClick={() => {
                  soundEngine.unlock();
                  soundEngine.playMenuConfirm();
                  onNextSong();
                }}
                className="flex items-center gap-2 -skew-x-12 rounded-2xl bg-gradient-to-r from-[#FF2E88] to-[#FF7A00] px-8 py-3 font-display text-sm font-black italic text-white shadow-lg hover:scale-105"
              >
                <span className="flex skew-x-12 items-center gap-2">
                  PRÓXIMA MÚSICA
                  <SkipForward className="h-4 w-4 fill-white" />
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
