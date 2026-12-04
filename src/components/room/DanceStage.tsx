"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Square,
  Volume2,
  VolumeX,
  Video as VideoIcon,
  Clock,
  Sparkles,
  Star,
  PanelRightClose,
  PanelRightOpen,
  MessageCircle,
  Crown,
  Flame,
} from "lucide-react";
import {
  OFFICIAL_RATING_STYLE,
  type LiveSyncTelemetry,
  type PoseTrackData,
  type ReactionKey,
  type RoomPlayer,
  type UbiArtSong,
} from "@/lib/dance-engine/types";
import { calculateStars, getSongMaxScore } from "@/lib/dance-engine/evaluator";
import { computeDriftCorrection } from "@/lib/sync/clockSync";
import { soundEngine } from "@/lib/audio/sfx";
import { PictogramRail } from "./PictogramRail";
import { KaraokeOverlay } from "./KaraokeOverlay";
import { WebcamGrid } from "./WebcamGrid";

export interface FloatingReaction {
  id: string;
  nickname: string;
  label: string;
  reactionKey: ReactionKey;
}

interface DanceStageProps {
  song: UbiArtSong;
  poseTrack?: PoseTrackData | null;
  isPlaying: boolean;
  sweatMode: boolean;
  musicVolume: number;
  playbackStartAtHostMs: number | null;
  getHostNowMs: () => number;
  clockOffsetMs: number;
  clockRttMs: number;
  isHost: boolean;
  players: RoomPlayer[];
  localPlayerId: string | null;
  localStream: MediaStream | null;
  overlayCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  trackerLoading: boolean;
  trackerError: string | null;
  trackerFps: number;
  trackerEnergy: number;
  showSyncDebug?: boolean;
  showExtraOverlays?: boolean;
  liveTelemetry?: LiveSyncTelemetry | null;
  livekitToken: string | null;
  livekitUrl: string | null;
  onLivekitStreamReady: (stream: MediaStream | null) => void;
  floatingReactions: FloatingReaction[];
  clipMode: boolean;
  onToggleClipMode: () => void;
  onStopMatch: () => void;
  onTimeUpdateMs: (songTimeMs: number) => void;
  onVideoDurationResolved: (songId: string, durationMs: number) => void;
  onSongFinished: () => void;
  chatDrawer?: React.ReactNode;
}

/**
 * Palco Oficial In-Game 100% Viewport (Just Dance 2020–2022):
 * - Suporta 6+ jogadores simultâneos com barras chanfradas (-skew-x-12) no topo
 * - P1..P6+ cores neon oficiais, 5 Estrelas + SUPERSTAR + MEGASTAR + Sweat Kcal
 * - Explosões visuais oficiais (X, OK, GOOD, SUPER, PERFECT, YEAH!) + onda Gold Move
 * - Esteira de pictogramas pulsando no BPM, karaokê e webcams/chat recolhíveis
 */
export function DanceStage({
  song,
  poseTrack = null,
  isPlaying,
  sweatMode,
  musicVolume,
  playbackStartAtHostMs,
  getHostNowMs,
  clockOffsetMs,
  clockRttMs,
  isHost,
  players,
  localPlayerId,
  localStream,
  overlayCanvasRef,
  trackerLoading,
  trackerError,
  trackerFps,
  trackerEnergy,
  showSyncDebug,
  showExtraOverlays = false,
  liveTelemetry,
  livekitToken,
  livekitUrl,
  onLivekitStreamReady,
  floatingReactions,
  clipMode,
  onToggleClipMode,
  onStopMatch,
  onTimeUpdateMs,
  onVideoDurationResolved,
  onSongFinished,
  chatDrawer,
}: DanceStageProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [currentTimeMs, setCurrentTimeMs] = useState(0);
  const [countdownSec, setCountdownSec] = useState<number | null>(null);
  const [driftMs, setDriftMs] = useState(0);
  const [muted, setMuted] = useState(false);
  const [showSideCameras, setShowSideCameras] = useState(true);
  const [showFloatingChat, setShowFloatingChat] = useState(false);

  const lastCountdownRef = useRef<number | null>(null);
  const finishedTriggeredRef = useRef(false);
  const prevStarsRef = useRef<Record<string, number>>({});
  const prevTierRef = useRef<Record<string, "none" | "super" | "mega">>({});
  const lastGoldCueRef = useRef<string | null>(null);

  const hasSeparateAudio = Boolean(song.audioUrl);
  const songMaxScore = useMemo(
    () => getSongMaxScore(song, poseTrack),
    [song, poseTrack]
  );

  // Sincroniza o slider de volume de Música com os elementos <video> / <audio>
  useEffect(() => {
    soundEngine.setMuted(muted);
    if (audioRef.current) {
      audioRef.current.muted = muted;
      audioRef.current.volume = musicVolume;
    }
    if (videoRef.current) {
      videoRef.current.muted = hasSeparateAudio ? true : muted;
      videoRef.current.volume = musicVolume;
    }
  }, [muted, musicVolume, hasSeparateAudio]);

  // SFX de estrela (1..5), SUPERSTAR e MEGASTAR
  useEffect(() => {
    for (const p of players) {
      if (p.role === "spectator") continue;
      const wholeStars = Math.floor(p.stars);
      const prev = prevStarsRef.current[p.id] ?? 0;
      if (wholeStars > prev && wholeStars >= 1 && wholeStars <= 5) {
        prevStarsRef.current[p.id] = wholeStars;
        soundEngine.playStarEarned(wholeStars);
      }

      const progress = calculateStars(p.score, songMaxScore);
      const currentTier: "none" | "super" | "mega" = progress.isMegastar
        ? "mega"
        : progress.isSuperstar
          ? "super"
          : "none";
      const prevTier = prevTierRef.current[p.id] ?? "none";
      if (currentTier !== prevTier) {
        prevTierRef.current[p.id] = currentTier;
        if (currentTier === "mega") soundEngine.playMegastar();
        else if (currentTier === "super") soundEngine.playSuperstar();
      }
    }
  }, [players, songMaxScore]);

  // Loop NTP 60fps + Watchdog de Drift (>150ms)
  useEffect(() => {
    if (!isPlaying || !playbackStartAtHostMs) {
      setCurrentTimeMs(0);
      setCountdownSec(null);
      setDriftMs(0);
      lastCountdownRef.current = null;
      finishedTriggeredRef.current = false;
      prevStarsRef.current = {};
      prevTierRef.current = {};
      lastGoldCueRef.current = null;
      if (videoRef.current) {
        videoRef.current.pause();
        videoRef.current.currentTime = 0;
      }
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
      }
      return;
    }

    let rafId = 0;
    let lastWatchdogCheck = 0;
    let lastHudTick = 0;

    const tick = () => {
      const hostNow = getHostNowMs();
      const elapsedMs = hostNow - playbackStartAtHostMs;

      if (elapsedMs < 0) {
        const remaining = Math.ceil(Math.abs(elapsedMs) / 1000);
        setCountdownSec(remaining);
        if (lastCountdownRef.current !== remaining) {
          lastCountdownRef.current = remaining;
          soundEngine.playCountdownTick(false);
        }
      } else {
        if (lastCountdownRef.current !== 0) {
          lastCountdownRef.current = 0;
          soundEngine.playCountdownTick(true);
        }
        setCountdownSec(null);

        const vid = videoRef.current;
        const aud = audioRef.current;
        const videoDurationMs =
          vid && Number.isFinite(vid.duration) && vid.duration > 1
            ? Math.round(vid.duration * 1000)
            : song.durationMs;

        const clampedMs = Math.min(elapsedMs, videoDurationMs);

        if (hostNow - lastHudTick >= 15) {
          lastHudTick = hostNow;
          setCurrentTimeMs(clampedMs);
          onTimeUpdateMs(clampedMs);
        }

        if (vid && vid.paused && clampedMs < videoDurationMs) {
          void vid.play().catch(() => undefined);
        }
        if (aud && hasSeparateAudio && aud.paused && clampedMs < videoDurationMs) {
          void aud.play().catch(() => undefined);
        }

        if (hostNow - lastWatchdogCheck >= 500) {
          lastWatchdogCheck = hostNow;
          const expectedSec = clampedMs / 1000;

          if (vid && vid.readyState >= 1) {
            const correction = computeDriftCorrection(
              expectedSec,
              vid.currentTime
            );
            setDriftMs(correction.driftMs);
            if (correction.action === "seek") {
              vid.currentTime = expectedSec;
              vid.playbackRate = 1.0;
            } else if (correction.action === "nudge") {
              vid.playbackRate = correction.targetPlaybackRate;
            } else if (vid.playbackRate !== 1.0) {
              vid.playbackRate = 1.0;
            }
          }

          if (aud && hasSeparateAudio && aud.readyState >= 1) {
            const audCorrection = computeDriftCorrection(
              expectedSec,
              aud.currentTime
            );
            if (audCorrection.action === "seek") {
              aud.currentTime = expectedSec;
              aud.playbackRate = 1.0;
            } else if (audCorrection.action === "nudge") {
              aud.playbackRate = audCorrection.targetPlaybackRate;
            } else if (aud.playbackRate !== 1.0) {
              aud.playbackRate = 1.0;
            }
          }
        }

        if (elapsedMs >= videoDurationMs && !finishedTriggeredRef.current) {
          finishedTriggeredRef.current = true;
          onSongFinished();
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [
    song.durationMs,
    isPlaying,
    playbackStartAtHostMs,
    getHostNowMs,
    hasSeparateAudio,
    onTimeUpdateMs,
    onSongFinished,
  ]);

  const effectiveGoldMoves = useMemo(
    () =>
      poseTrack && poseTrack.goldMoves.length > 0
        ? poseTrack.goldMoves
        : song.goldMoves,
    [poseTrack, song.goldMoves]
  );

  const activeGoldMove = useMemo(
    () =>
      effectiveGoldMoves.find(
        (gm) =>
          currentTimeMs >= gm.startMs - 550 && currentTimeMs <= gm.endMs + 250
      ) ?? null,
    [effectiveGoldMoves, currentTimeMs]
  );

  const isGoldWindow = Boolean(activeGoldMove);

  useEffect(() => {
    if (isPlaying && activeGoldMove && lastGoldCueRef.current !== activeGoldMove.id) {
      lastGoldCueRef.current = activeGoldMove.id;
      soundEngine.playGoldMoveCue();
    }
  }, [isPlaying, activeGoldMove]);

  const activeDancers = useMemo(
    () => players.filter((p) => p.role !== "spectator"),
    [players]
  );

  const totalDurationMs = useMemo(() => {
    const vidDur = videoRef.current?.duration;
    if (vidDur && Number.isFinite(vidDur) && vidDur > 1) {
      return Math.round(vidDur * 1000);
    }
    return song.durationMs;
  }, [song.durationMs, currentTimeMs]);

  const progressPct = Math.min(
    100,
    (currentTimeMs / Math.max(1, totalDurationMs)) * 100
  );

  return (
    <div className="fixed inset-0 z-30 overflow-hidden bg-black">
      {/* Vídeo protagonista em 100% viewport (60fps nativos) */}
      <video
        ref={videoRef}
        key={song.videoUrl}
        src={song.videoUrl}
        playsInline
        preload="auto"
        muted={hasSeparateAudio ? true : muted}
        onLoadedMetadata={(e) => {
          const dur = e.currentTarget.duration;
          if (Number.isFinite(dur) && dur > 1) {
            onVideoDurationResolved(song.id, Math.round(dur * 1000));
          }
        }}
        onEnded={() => {
          if (!finishedTriggeredRef.current && isPlaying) {
            finishedTriggeredRef.current = true;
            onSongFinished();
          }
        }}
        className="h-full w-full object-cover"
      />

      {song.audioUrl && (
        <audio
          ref={audioRef}
          key={song.audioUrl}
          src={song.audioUrl}
          preload="auto"
          muted={muted}
        />
      )}

      {/* Onda expansiva dourada em tela inteira nos Gold Moves */}
      {isGoldWindow && isPlaying && (
        <div className="pointer-events-none fixed inset-0 z-10 flex items-center justify-center">
          <div className="animate-gold-wave h-[70vmin] w-[70vmin] rounded-full border-4 border-[#FFD426] shadow-[0_0_100px_rgba(255,212,38,0.9)]" />
          <div
            className="absolute inset-0 border-4 border-[#FFD426]/85"
            style={{
              boxShadow: "inset 0 0 90px rgba(255, 212, 38, 0.45)",
            }}
          />
        </div>
      )}

      {/* TOPO ESQUERDO/CENTRO: Barras inclinadas oficiais para até 6+ Jogadores Simultâneos */}
      <div className="pointer-events-none fixed left-4 right-72 top-4 z-20 flex flex-wrap items-start gap-2.5 sm:left-6 sm:top-5">
        {activeDancers.map((player, idx) => {
          const progress = calculateStars(player.score, songMaxScore);
          const isRecentRating =
            player.latestRating &&
            player.latestRatingAt &&
            Date.now() - player.latestRatingAt < 1200;
          const ratingMeta = player.latestRating
            ? OFFICIAL_RATING_STYLE[player.latestRating]
            : null;
          const slotTag = `P${player.slotNumber ?? idx + 1}`;
          const compact = activeDancers.length >= 4;

          return (
            <div key={player.id} className="relative pt-6">
              {/* Explosão visual oficial acima da barra */}
              {isRecentRating && ratingMeta && (
                <div
                  key={`${player.id}-${player.latestRatingAt}`}
                  className="animate-rating-pop absolute -top-1 left-2 font-display text-xl font-black italic tracking-wider drop-shadow-[0_3px_12px_rgba(0,0,0,0.98)] sm:text-2xl"
                  style={{ color: ratingMeta.color }}
                >
                  {ratingMeta.label}
                </div>
              )}

              <div
                className={`-skew-x-12 rounded-xl border-2 bg-black/70 px-3 py-1.5 backdrop-blur-md ${
                  compact ? "min-w-[165px]" : "min-w-[215px] sm:min-w-[240px]"
                }`}
                style={{
                  borderColor: player.color,
                  boxShadow: `0 6px 22px ${player.color}55`,
                }}
              >
                <div className="skew-x-12">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 truncate font-display text-xs font-black uppercase text-white">
                      <span
                        className="rounded px-1.5 py-0.2 text-[9px] font-black text-[#090B1A]"
                        style={{ backgroundColor: player.color }}
                      >
                        {slotTag}
                      </span>
                      <span className="max-w-[92px] truncate">
                        {player.nickname}
                      </span>
                    </span>
                    <span className="font-mono-num text-xs font-black text-white sm:text-sm">
                      {player.score.toLocaleString("pt-BR")}
                    </span>
                  </div>

                  {/* Barra de progresso inclinada */}
                  <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-white/20">
                    <div
                      className="h-full rounded-full transition-all duration-200"
                      style={{
                        width: `${Math.round(progress.progress * 100)}%`,
                        background: progress.isMegastar
                          ? "linear-gradient(90deg, #FFD426, #FF2E88, #00E5FF)"
                          : `linear-gradient(90deg, ${player.color}, #FFD426)`,
                      }}
                    />
                  </div>

                  {/* 5 Estrelas + SUPERSTAR/MEGASTAR + Sweat Kcal */}
                  <div className="mt-1 flex items-center justify-between gap-1">
                    <div className="flex items-center gap-0.5">
                      {[1, 2, 3, 4, 5].map((starNum) => {
                        const earned = player.stars >= starNum;
                        return (
                          <Star
                            key={starNum}
                            className={`h-3 w-3 ${
                              earned
                                ? "animate-star-pop fill-[#FFD426] text-[#FFD426]"
                                : "text-white/25"
                            }`}
                          />
                        );
                      })}
                    </div>

                    <div className="flex items-center gap-1">
                      {sweatMode && (
                        <span className="font-mono-num flex items-center gap-0.5 text-[9px] font-bold text-[#A3FF12]">
                          <Flame className="h-2.5 w-2.5" />
                          {Math.round(player.caloriesBurned ?? 0)}
                        </span>
                      )}

                      {progress.isMegastar ? (
                        <span className="flex items-center gap-0.5 rounded bg-[#FFD426] px-1.5 py-0.2 text-[8px] font-black text-[#090B1A]">
                          <Crown className="h-2.5 w-2.5" />
                          MEGASTAR
                        </span>
                      ) : progress.isSuperstar ? (
                        <span className="rounded bg-[#00E5FF] px-1.5 py-0.2 text-[8px] font-black text-[#090B1A]">
                          SUPERSTAR
                        </span>
                      ) : null}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          );
        })}

        {song.secret && (
          <div className="mt-6 flex -skew-x-12 items-center gap-1.5 rounded-xl border-2 border-[#FFD426] bg-gradient-to-r from-[#FFD426] to-[#FF2E88] px-3.5 py-1.5 text-[11px] font-black uppercase tracking-wider text-[#090B1A] shadow-[0_0_24px_rgba(255,212,38,0.6)]">
            <span className="skew-x-12">SECRET • BOSTOLOGIA</span>
          </div>
        )}

        {isGoldWindow && isPlaying && (
          <div className="mt-6 flex -skew-x-12 items-center gap-1.5 rounded-xl border-2 border-white bg-[#FFD426] px-4 py-1.5 text-xs font-black uppercase tracking-wider text-[#090B1A] shadow-[0_0_28px_#FFD426]">
            <Sparkles className="h-4 w-4 skew-x-12" />
            <span className="skew-x-12">GOLD MOVE!</span>
          </div>
        )}
      </div>

      {/* Controles discretos no canto superior direito */}
      <div className="fixed right-4 top-4 z-30 flex items-center gap-2 sm:right-6 sm:top-5">
        {!clipMode && (
          <>
            <span className="font-mono-num hidden items-center gap-1 rounded-full border border-white/25 bg-black/55 px-3 py-1.5 text-[11px] font-semibold text-white backdrop-blur-md md:flex">
              <Clock className="h-3 w-3 text-[#00E5FF]" />
              {isHost ? "HOST" : `${clockOffsetMs}ms · RTT ${clockRttMs}ms`}
              {isPlaying ? ` · Δ${driftMs}ms` : ""}
            </span>

            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              aria-label={muted ? "Ativar som" : "Silenciar"}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-white/25 bg-black/60 text-white backdrop-blur-md hover:border-white"
            >
              {muted ? (
                <VolumeX className="h-4 w-4 text-[#FF3355]" />
              ) : (
                <Volume2 className="h-4 w-4" />
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                soundEngine.unlock();
                soundEngine.playMenuNavigate();
                setShowSideCameras((v) => !v);
              }}
              className="flex items-center gap-1.5 rounded-full border border-white/25 bg-black/60 px-3 py-1.5 text-xs font-bold text-white backdrop-blur-md hover:border-[#00E5FF]"
            >
              {showSideCameras ? (
                <PanelRightClose className="h-3.5 w-3.5 text-[#00E5FF]" />
              ) : (
                <PanelRightOpen className="h-3.5 w-3.5 text-[#00E5FF]" />
              )}
              Câmeras
            </button>

            {chatDrawer && (
              <button
                type="button"
                onClick={() => {
                  soundEngine.unlock();
                  soundEngine.playMenuNavigate();
                  setShowFloatingChat((v) => !v);
                }}
                className="flex items-center gap-1.5 rounded-full border border-white/25 bg-black/60 px-3 py-1.5 text-xs font-bold text-white backdrop-blur-md hover:border-[#22FF66]"
              >
                <MessageCircle className="h-3.5 w-3.5 text-[#22FF66]" />
                Chat
              </button>
            )}
          </>
        )}

        <button
          type="button"
          onClick={() => {
            soundEngine.unlock();
            soundEngine.playMenuNavigate();
            onToggleClipMode();
          }}
          className={`flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-bold backdrop-blur-md transition ${
            clipMode
              ? "border-[#FF2E88] bg-[#FF2E88] text-white"
              : "border-white/25 bg-black/60 text-white hover:border-[#FF2E88]"
          }`}
        >
          <VideoIcon className="h-3.5 w-3.5" />
          {clipMode ? "Sair Modo Clip" : "Modo Clip"}
        </button>

        {!clipMode && (
          <button
            type="button"
            onClick={() => {
              soundEngine.unlock();
              soundEngine.playMenuBack();
              onStopMatch();
            }}
            className="flex items-center gap-1.5 rounded-full border border-[#FF3355]/60 bg-[#FF3355]/85 px-3.5 py-1.5 text-xs font-bold text-white shadow hover:bg-[#FF3355]"
          >
            <Square className="h-3 w-3 fill-white" />
            Encerrar
          </button>
        )}
      </div>

      {/* Lateral direita flutuante: Webcams LiveKit (6+) + Chat recolhível — margem inferior livre para pictogramas reais do vídeo */}
      {showSideCameras && (
        <div className="fixed right-4 top-16 z-20 flex max-h-[calc(100vh-11rem)] w-64 flex-col gap-2 overflow-y-auto sm:right-6">
          <WebcamGrid
            players={players}
            localPlayerId={localPlayerId}
            localStream={localStream}
            overlayCanvasRef={overlayCanvasRef}
            trackerLoading={trackerLoading}
            trackerError={trackerError}
            trackerFps={trackerFps}
            trackerEnergy={trackerEnergy}
            showSyncDebug={showSyncDebug}
            liveTelemetry={liveTelemetry}
            livekitToken={livekitToken}
            livekitUrl={livekitUrl}
            onLivekitStreamReady={onLivekitStreamReady}
            clipMode={clipMode}
          />

          {!clipMode && showFloatingChat && chatDrawer && (
            <div className="max-h-72 overflow-hidden rounded-2xl shadow-2xl">
              {chatDrawer}
            </div>
          )}
        </div>
      )}

      {/* Contagem Cinematográfica 3, 2, 1 */}
      {countdownSec !== null && (
        <div className="pointer-events-none fixed inset-0 z-30 flex flex-col items-center justify-center bg-black/45 backdrop-blur-xs">
          <span className="font-display text-sm font-black uppercase tracking-[0.35em] text-[#00E5FF]">
            {song.title}
          </span>
          <span className="font-display mt-2 text-8xl font-black italic text-white drop-shadow-[0_0_36px_rgba(255,46,136,0.9)]">
            {countdownSec}
          </span>
        </div>
      )}

      {/* Canto inferior esquerdo: Karaokê (somente UbiArt .ktape real ou se usuário ligar nas Configurações) */}
      {isPlaying &&
        (song.hasRealUbiArtTape || showExtraOverlays) &&
        song.lyrics.length > 0 && (
          <div className="fixed bottom-5 left-4 z-20 sm:left-6">
            <KaraokeOverlay
              lyrics={song.lyrics}
              currentTimeMs={currentTimeMs}
              accentColor={song.accentColor}
            />
          </div>
        )}

      {/* Reações da plateia */}
      <div className="pointer-events-none fixed bottom-36 right-6 z-20 flex flex-col items-end gap-2">
        {floatingReactions.map((r) => (
          <div
            key={r.id}
            className="animate-reaction-float rounded-full border border-white/30 bg-black/75 px-3.5 py-1 text-xs font-bold text-white shadow-lg backdrop-blur"
          >
            <span className="text-[#00E5FF]">{r.nickname}</span>: {r.label}
          </div>
        ))}
      </div>

      {/* Canto inferior direito: Esteira de Pictogramas (oculta por padrão em vídeos de gameplay que já têm pictogramas reais) */}
      {isPlaying && (song.hasRealUbiArtTape || showExtraOverlays) && (
        <div className="fixed bottom-4 right-4 z-20 sm:right-6">
          <PictogramRail
            pictograms={song.pictograms}
            currentTimeMs={currentTimeMs}
            bpm={song.bpm}
            accentColor={song.accentColor}
          />
        </div>
      )}

      {/* Barra de progresso na borda inferior */}
      <div className="fixed inset-x-0 bottom-0 z-30 h-1.5 bg-white/15">
        <div
          className="h-full transition-all duration-100"
          style={{
            width: `${progressPct}%`,
            background: isGoldWindow
              ? "#FFD426"
              : `linear-gradient(90deg, ${song.accentColor}, ${
                  song.secondaryColor ?? "#00E5FF"
                })`,
          }}
        />
      </div>
    </div>
  );
}
