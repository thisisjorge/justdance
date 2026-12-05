"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import QRCode from "qrcode";
import {
  ArrowLeft,
  Copy,
  Check,
  Smartphone,
  Camera,
  Eye,
  X,
  Settings,
  Flame,
  User,
} from "lucide-react";
import { isSupabaseConfigured } from "@/lib/supabase/client";
import {
  PLAYER_NEON_COLORS,
  type LiveSyncTelemetry,
  type MotionSample,
  type PlayerPoseFrame,
  type PlayerRole,
  type PoseTrackData,
  type RatingOrGold,
  type RoomPlayer,
  type UbiArtSong,
} from "@/lib/dance-engine/types";
import {
  createLocalVideoSong,
  parseCustomUbiArtSong,
} from "@/lib/dance-engine/songs";
import {
  HybridMoveEvaluator,
  calculateStars,
  generateVideoDirectCurves,
  getSongMaxScore,
} from "@/lib/dance-engine/evaluator";
import { soundEngine, type AudioVolumes } from "@/lib/audio/sfx";
import { useWebcamTracker } from "@/hooks/useWebcamTracker";
import { useClockSync } from "@/hooks/useClockSync";
import {
  useRoomRealtime,
  type PlaybackStartPayload,
  type ReactionBroadcastPayload,
} from "@/hooks/useRoomRealtime";
import { RolePickerModal } from "./RolePickerModal";
import { SongCarousel, type PlaylistFilter } from "./SongCarousel";
import { CoachSelectScreen } from "./CoachSelectScreen";
import { DanceStage, type FloatingReaction } from "./DanceStage";
import { PartyChat } from "./PartyChat";
import { PodiumModal } from "./PodiumModal";
import { SettingsModal } from "./SettingsModal";
import { SongDownloaderModal } from "./SongDownloaderModal";
import { ReplaceVideoModal } from "./ReplaceVideoModal";

interface RoomClientProps {
  roomCode: string;
}

type RoomPhase = "carousel" | "coach-select" | "playing" | "podium";

export function RoomClient({ roomCode }: RoomClientProps) {
  const normalizedCode = roomCode.toUpperCase();

  const [playerId, setPlayerId] = useState<string>("p-local");
  useEffect(() => {
    if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
      setPlayerId(`p-${crypto.randomUUID().slice(0, 8)}`);
    } else {
      setPlayerId(`p-${Math.random().toString(36).slice(2, 10)}`);
    }
  }, []);

  const [initialNick, setInitialNick] = useState("");
  const [localPlayer, setLocalPlayer] = useState<RoomPlayer | null>(null);

  const [songs, setSongs] = useState<UbiArtSong[]>([]);
  const [songsLoading, setSongsLoading] = useState(true);
  const [localToolsAvailable, setLocalToolsAvailable] = useState(false);
  const [selectedSongId, setSelectedSongId] = useState<string | null>(null);
  const [playlistFilter, setPlaylistFilter] = useState<PlaylistFilter>("all");

  const [phase, setPhase] = useState<RoomPhase>("carousel");
  const [sweatMode, setSweatMode] = useState(false);
  const [showSyncDebug, setShowSyncDebug] = useState(false);
  const [showExtraOverlays, setShowExtraOverlays] = useState(false);
  const [syncOffsetMs, setSyncOffsetMs] = useState(0);
  const [replaceVideoTarget, setReplaceVideoTarget] =
    useState<UbiArtSong | null>(null);
  const [selectedPoseTrack, setSelectedPoseTrack] =
    useState<PoseTrackData | null>(null);
  const [liveTelemetry, setLiveTelemetry] =
    useState<LiveSyncTelemetry | null>(null);
  const [volumes, setVolumes] = useState<AudioVolumes>(() =>
    soundEngine.getVolumes()
  );

  const [showSettings, setShowSettings] = useState(false);
  const [showDownloader, setShowDownloader] = useState(false);
  const [showCustomModal, setShowCustomModal] = useState(false);
  const [customJsonDraft, setCustomJsonDraft] = useState("");
  const [customJsonError, setCustomJsonError] = useState<string | null>(null);
  const [unlockedSecrets, setUnlockedSecrets] = useState<string[]>([]);
  const [secretBanner, setSecretBanner] = useState<string | null>(null);

  const [playbackStartAtHostMs, setPlaybackStartAtHostMs] = useState<
    number | null
  >(null);
  const [clipMode, setClipMode] = useState(false);

  const [livekitCreds, setLivekitCreds] = useState<{
    token: string | null;
    url: string | null;
    demoMode: boolean;
  }>({ token: null, url: null, demoMode: true });
  const [livekitStream, setLivekitStream] = useState<MediaStream | null>(null);

  const [floatingReactions, setFloatingReactions] = useState<
    FloatingReaction[]
  >([]);
  const [showPairPopover, setShowPairPopover] = useState(false);
  const [pairQrDataUrl, setPairQrDataUrl] = useState<string | null>(null);
  const [copiedRoomLink, setCopiedRoomLink] = useState(false);

  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const evaluatorRef = useRef(new HybridMoveEvaluator());
  const poseTrackCacheRef = useRef<Map<string, PoseTrackData>>(new Map());
  const currentSongTimeRef = useRef(0);
  const lastTelemetryAtRef = useRef(0);
  const localStatsRef = useRef({
    score: 0,
    combo: 0,
    perfectCount: 0,
    goldMovesHit: 0,
    caloriesBurned: 0,
  });

  useEffect(() => {
    return soundEngine.subscribeVolumes(setVolumes);
  }, []);

  const visibleSongs = useMemo(
    () =>
      songs.filter(
        (s) =>
          !s.secret ||
          unlockedSecrets.includes((s.secretCode ?? "bostologia").toLowerCase())
      ),
    [songs, unlockedSecrets]
  );

  const selectedSong = useMemo(
    () =>
      visibleSongs.find((s) => s.id === selectedSongId) ??
      visibleSongs[0] ??
      null,
    [visibleSongs, selectedSongId]
  );

  const loadSongs = useCallback(async (selectSlug?: string) => {
    setSongsLoading(true);
    try {
      const res = await fetch("/api/songs", { cache: "no-store" });
      const data = (await res.json()) as {
        songs?: UbiArtSong[];
        localToolsAvailable?: boolean;
      };
      const fetched = Array.isArray(data.songs) ? data.songs : [];
      setLocalToolsAvailable(Boolean(data.localToolsAvailable));
      setSongs((prev) => {
        const localOnly = prev.filter((s) => s.videoUrl.startsWith("blob:"));
        return [...fetched, ...localOnly];
      });
      if (selectSlug) {
        setSelectedSongId(selectSlug);
      } else {
        const firstPublic = fetched.find((s) => !s.secret) ?? fetched[0];
        if (firstPublic) {
          setSelectedSongId((curr) => curr ?? firstPublic.id);
        }
      }
    } catch {
      // mantém estado atual
    } finally {
      setSongsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSongs();
  }, [loadSongs]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const saved = window.sessionStorage.getItem("justparty_nickname");
    if (saved) setInitialNick(saved);
    const savedDebug = window.localStorage.getItem("justparty_sync_debug");
    if (savedDebug === "1") setShowSyncDebug(true);
    const savedExtra = window.localStorage.getItem("justparty_extra_overlays");
    if (savedExtra === "1") setShowExtraOverlays(true);
    const savedOffset = window.localStorage.getItem("justparty_sync_offset_ms");
    if (savedOffset !== null) {
      const parsed = Number(savedOffset);
      if (Number.isFinite(parsed)) {
        const clamped = Math.max(-400, Math.min(400, Math.round(parsed)));
        setSyncOffsetMs(clamped);
        evaluatorRef.current.setSyncOffsetMs(clamped);
      }
    }
  }, []);

  // Gera QR Code do celular
  useEffect(() => {
    if (typeof window === "undefined" || !localPlayer) return;
    const url = `${window.location.origin}/play/${encodeURIComponent(
      normalizedCode
    )}?playerId=${encodeURIComponent(localPlayer.id)}&name=${encodeURIComponent(
      localPlayer.nickname
    )}`;
    QRCode.toDataURL(url, {
      width: 200,
      margin: 1,
      color: { dark: "#10142A", light: "#FFFFFF" },
    })
      .then(setPairQrDataUrl)
      .catch(() => setPairQrDataUrl(null));
  }, [normalizedCode, localPlayer]);

  // Busca token LiveKit
  useEffect(() => {
    if (!localPlayer) return;
    let cancelled = false;

    fetch("/api/livekit/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        roomCode: normalizedCode,
        identity: localPlayer.id,
        name: localPlayer.nickname,
        role: localPlayer.role,
      }),
    })
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return;
        setLivekitCreds({
          token: data.token ?? null,
          url: data.url ?? null,
          demoMode: Boolean(data.demoMode),
        });
      })
      .catch(() => {
        if (!cancelled) {
          setLivekitCreds({ token: null, url: null, demoMode: true });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [localPlayer, normalizedCode]);

  const handleSongSelectIncoming = useCallback(
    (songId: string, customSong?: UbiArtSong) => {
      if (customSong) {
        setSongs((prev) =>
          prev.some((s) => s.id === customSong.id) ? prev : [...prev, customSong]
        );
      }
      setSelectedSongId(songId);
    },
    []
  );

  const handlePlaybackStartIncoming = useCallback(
    (payload: PlaybackStartPayload) => {
      soundEngine.stopMenuTheme();
      handleSongSelectIncoming(payload.songId, payload.customSong);
      evaluatorRef.current.reset();
      localStatsRef.current = {
        score: 0,
        combo: 0,
        perfectCount: 0,
        goldMovesHit: 0,
        caloriesBurned: 0,
      };
      setPlaybackStartAtHostMs(payload.startAtHostMs);
      setPhase("playing");
    },
    [handleSongSelectIncoming]
  );

  const handlePlaybackStopIncoming = useCallback(() => {
    setPlaybackStartAtHostMs(null);
    setPhase("podium");
  }, []);

  const handleReactionIncoming = useCallback(
    (payload: ReactionBroadcastPayload) => {
      soundEngine.playReaction(payload.reactionKey);
      setFloatingReactions((prev) => [
        ...prev.slice(-7),
        {
          id: payload.id,
          nickname: payload.nickname,
          label: payload.label,
          reactionKey: payload.reactionKey,
        },
      ]);
      window.setTimeout(() => {
        setFloatingReactions((prev) => prev.filter((r) => r.id !== payload.id));
      }, 2500);
    },
    []
  );

  const isPlaying = phase === "playing";

  const handleMobileMotionIncoming = useCallback(
    (payload: { playerId: string }, sample: MotionSample) => {
      if (!localPlayer) return;
      if (payload.playerId !== localPlayer.id && isSupabaseConfigured()) {
        return;
      }
      if (!isPlaying) return;
      evaluatorRef.current.pushSample(sample, currentSongTimeRef.current);
    },
    [localPlayer, isPlaying]
  );

  const handleSecretUnlockIncoming = useCallback(
    (payload: { code: string; unlockedBy: string }) => {
      const clean = payload.code.toLowerCase();
      setUnlockedSecrets((prev) =>
        prev.includes(clean) ? prev : [...prev, clean]
      );
      soundEngine.unlock();
      soundEngine.playGoldMoveCue();
      soundEngine.playPodiumFanfare();
      setSecretBanner(
        `EASTER EGG DESBLOQUEADO — PACK ${clean.toUpperCase()} 🐐`
      );
      window.setTimeout(() => setSecretBanner(null), 6500);
    },
    []
  );

  const realtime = useRoomRealtime({
    roomCode: normalizedCode,
    localPlayer,
    onMobileMotion: handleMobileMotionIncoming,
    onPlaybackStart: handlePlaybackStartIncoming,
    onPlaybackStop: handlePlaybackStopIncoming,
    onSongSelect: handleSongSelectIncoming,
    onReaction: handleReactionIncoming,
    onSecretUnlock: handleSecretUnlockIncoming,
  });

  const handleUnlockSecretLocal = useCallback(
    (code: string) => {
      const clean = code.toLowerCase();
      setUnlockedSecrets((prev) =>
        prev.includes(clean) ? prev : [...prev, clean]
      );
      soundEngine.unlock();
      soundEngine.playGoldMoveCue();
      soundEngine.playPodiumFanfare();
      setSecretBanner(
        `EASTER EGG DESBLOQUEADO — PACK ${clean.toUpperCase()} 🐐`
      );
      window.setTimeout(() => setSecretBanner(null), 6500);
      realtime.broadcastSecretUnlock(clean);
    },
    [realtime]
  );

  const clockSync = useClockSync({
    channel: realtime.channel,
    playerId: localPlayer?.id ?? null,
    isHost: realtime.isHost,
    isConnected: realtime.isConnected,
  });

  const handleWebcamSample = useCallback(
    (sample: MotionSample) => {
      if (!isPlaying || localPlayer?.role !== "webcam") return;
      evaluatorRef.current.pushSample(sample, currentSongTimeRef.current);
    },
    [isPlaying, localPlayer?.role]
  );

  const handleWebcamPoseFrame = useCallback(
    (frame: PlayerPoseFrame) => {
      if (!isPlaying || localPlayer?.role !== "webcam") return;
      evaluatorRef.current.pushPoseFrame(frame, currentSongTimeRef.current);
    },
    [isPlaying, localPlayer?.role]
  );

  const shouldTrackWebcam = Boolean(
    localPlayer &&
      localPlayer.role === "webcam" &&
      (livekitCreds.demoMode || livekitStream !== null)
  );

  const webcamTracker = useWebcamTracker({
    enabled: shouldTrackWebcam,
    externalStream: livekitCreds.demoMode ? null : livekitStream,
    overlayCanvas: overlayCanvasRef.current,
    accentColor: localPlayer?.color ?? "#00E5FF",
    onMotionSample: handleWebcamSample,
    onPoseFrame: handleWebcamPoseFrame,
  });

  // Carrega pose_track.json sob demanda (com cache em memória) para a música selecionada
  useEffect(() => {
    const url = selectedSong?.poseTrackUrl;
    if (!url) {
      setSelectedPoseTrack(null);
      evaluatorRef.current.setPoseTrack(null);
      return;
    }

    const cached = poseTrackCacheRef.current.get(url);
    if (cached) {
      setSelectedPoseTrack(cached);
      evaluatorRef.current.setPoseTrack(cached);
      return;
    }

    let cancelled = false;
    fetch(url, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: PoseTrackData | null) => {
        if (cancelled) return;
        if (data && Array.isArray(data.frames) && Array.isArray(data.windows)) {
          poseTrackCacheRef.current.set(url, data);
          setSelectedPoseTrack(data);
          evaluatorRef.current.setPoseTrack(data);
        } else {
          setSelectedPoseTrack(null);
          evaluatorRef.current.setPoseTrack(null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSelectedPoseTrack(null);
          evaluatorRef.current.setPoseTrack(null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selectedSong?.poseTrackUrl]);

  const songMaxScore = useMemo(
    () =>
      selectedSong ? getSongMaxScore(selectedSong, selectedPoseTrack) : 12000,
    [selectedSong, selectedPoseTrack]
  );

  const handleVideoDurationResolved = useCallback(
    (songId: string, durationMs: number) => {
      setSongs((prev) =>
        prev.map((s) => {
          if (s.id !== songId) return s;
          if (s.sourceMode === "ubiart" && s.moveSpaceCurves.length > 0) {
            return Math.abs(s.durationMs - durationMs) > 2000
              ? { ...s, durationMs }
              : s;
          }
          const regen = generateVideoDirectCurves(s.id, durationMs, s.bpm);
          return {
            ...s,
            durationMs,
            moveSpaceCurves: regen.moveSpaceCurves,
            goldMoves: regen.goldMoves,
          };
        })
      );
    },
    []
  );

  const handleStageTimeUpdate = useCallback(
    (songTimeMs: number) => {
      currentSongTimeRef.current = songTimeMs;
      if (
        !selectedSong ||
        !localPlayer ||
        localPlayer.role === "spectator" ||
        !isPlaying
      ) {
        return;
      }

      if (showSyncDebug && localPlayer.role === "webcam") {
        const nowPerf = performance.now();
        if (nowPerf - lastTelemetryAtRef.current >= 160) {
          lastTelemetryAtRef.current = nowPerf;
          setLiveTelemetry(evaluatorRef.current.getLiveTelemetry(songTimeMs));
        }
      }

      const results = evaluatorRef.current.evaluateReadyMoves(
        selectedSong,
        songTimeMs,
        localPlayer.role
      );

      if (results.length === 0) return;

      let latestRating: RatingOrGold | undefined;
      for (const res of results) {
        localStatsRef.current.score += res.totalAwarded;
        if (res.rating !== "X") {
          // Estima calorias gastas estilo Sweat Mode proporcional à energia do passo
          localStatsRef.current.caloriesBurned +=
            0.22 + Math.min(0.45, res.energyRatio * 0.25);
        }
        if (res.rating === "PERFECT" || res.rating === "SUPER") {
          localStatsRef.current.combo += 1;
        } else {
          localStatsRef.current.combo = 0;
        }
        if (res.rating === "PERFECT") {
          localStatsRef.current.perfectCount += 1;
        }
        if (res.goldBonus > 0) {
          localStatsRef.current.goldMovesHit += 1;
        }
        latestRating = res.goldBonus > 0 ? "GOLD" : res.rating;
        soundEngine.playRatingFeedback(res.rating, res.goldBonus > 0);
      }

      const starProgress = calculateStars(
        localStatsRef.current.score,
        songMaxScore
      );

      realtime.patchPlayerState(localPlayer.id, {
        caloriesBurned: localStatsRef.current.caloriesBurned,
      });

      realtime.broadcastScore({
        playerId: localPlayer.id,
        score: localStatsRef.current.score,
        stars: starProgress.stars,
        isMegastar: starProgress.isMegastar,
        combo: localStatsRef.current.combo,
        perfectCount: localStatsRef.current.perfectCount,
        goldMovesHit: localStatsRef.current.goldMovesHit,
        latestRating,
      });
    },
    [selectedSong, localPlayer, isPlaying, showSyncDebug, songMaxScore, realtime]
  );

  const handleSongFinished = useCallback(() => {
    setPlaybackStartAtHostMs(null);
    setPhase("podium");

    if (selectedSong && localPlayer && localPlayer.role !== "spectator") {
      const starProgress = calculateStars(
        localStatsRef.current.score,
        songMaxScore
      );
      void realtime.saveLeaderboardEntry({
        songId: selectedSong.id,
        songTitle: selectedSong.title,
        nickname: localPlayer.nickname,
        score: localStatsRef.current.score,
        stars: starProgress.stars,
        isMegastar: starProgress.isMegastar,
        perfectCount: localStatsRef.current.perfectCount,
        goldMovesHit: localStatsRef.current.goldMovesHit,
        inputMode: localPlayer.role,
      });
    }
  }, [selectedSong, localPlayer, songMaxScore, realtime]);

  const handleConfirmRole = (nickname: string, role: PlayerRole) => {
    window.sessionStorage.setItem("justparty_nickname", nickname);
    setLocalPlayer({
      id: playerId,
      userId: realtime.userId ?? playerId,
      nickname,
      role,
      color: PLAYER_NEON_COLORS[0],
      slotNumber: role === "spectator" ? undefined : 1,
      coachIndex: 0,
      caloriesBurned: 0,
      score: 0,
      stars: 0,
      isMegastar: false,
      combo: 0,
      perfectCount: 0,
      goldMovesHit: 0,
    });
  };

  const handleSwitchRole = (role: PlayerRole) => {
    if (!localPlayer) return;
    soundEngine.unlock();
    soundEngine.playMenuNavigate();
    setLocalPlayer({ ...localPlayer, role });
    if (role === "mobile") {
      setShowPairPopover(true);
    }
  };

  const handleStartMatch = useCallback(() => {
    if (!selectedSong) return;
    soundEngine.stopMenuTheme();
    const startAtHostMs = clockSync.getHostNowMs() + 3200;
    const isLocalBlob = selectedSong.videoUrl.startsWith("blob:");
    realtime.broadcastPlaybackStart({
      songId: selectedSong.id,
      customSong: isLocalBlob ? undefined : selectedSong,
      startAtHostMs,
      initiatorId: playerId,
    });
  }, [clockSync, selectedSong, realtime, playerId]);

  const handleNextSong = useCallback(() => {
    if (visibleSongs.length === 0) {
      setPhase("carousel");
      return;
    }
    const currIdx = visibleSongs.findIndex((s) => s.id === selectedSong?.id);
    const nextSong = visibleSongs[(currIdx + 1) % visibleSongs.length];
    setSelectedSongId(nextSong.id);
    if (!nextSong.videoUrl.startsWith("blob:")) {
      realtime.broadcastSongSelect(nextSong.id, nextSong);
    }
    setPhase("coach-select");
  }, [visibleSongs, selectedSong, realtime]);

  const handleCopyRoomLink = async () => {
    if (typeof window === "undefined") return;
    await navigator.clipboard.writeText(window.location.href);
    soundEngine.unlock();
    soundEngine.playPlayerJoin();
    setCopiedRoomLink(true);
    window.setTimeout(() => setCopiedRoomLink(false), 1800);
  };

  const handlePickLocalVideo = (file: File) => {
    const song = createLocalVideoSong(file);
    setSongs((prev) => [song, ...prev]);
    setSelectedSongId(song.id);
  };

  const handleImportCustomSong = (e: React.FormEvent) => {
    e.preventDefault();
    setCustomJsonError(null);
    try {
      const song = parseCustomUbiArtSong(customJsonDraft);
      setSongs((prev) => [song, ...prev]);
      setSelectedSongId(song.id);
      realtime.broadcastSongSelect(song.id, song);
      setShowCustomModal(false);
      setCustomJsonDraft("");
    } catch (err) {
      setCustomJsonError(
        err instanceof Error ? err.message : "Erro ao interpretar JSON UbiArt."
      );
    }
  };

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#080B1C] text-white">
      {!localPlayer && (
        <RolePickerModal
          roomCode={normalizedCode}
          playerId={playerId}
          initialNickname={initialNick}
          onConfirm={handleConfirmRole}
        />
      )}

      {/* Menus Console (Carrossel e Seleção de Coaches) */}
      {phase !== "playing" && (
        <div className="relative z-10 mx-auto flex min-h-screen max-w-[1440px] flex-col justify-between px-4 py-4 sm:px-8">
          {/* BARRA SUPERIOR ESTILO CONSOLE: DANCE | PLAYLISTS | MODO SWEAT | DANCER CARD | SALA | ENGRENAGEM */}
          <header className="relative z-20 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/"
                className="flex h-10 w-10 items-center justify-center rounded-full border border-white/25 bg-black/45 text-white backdrop-blur hover:border-white"
              >
                <ArrowLeft className="h-4 w-4" />
              </Link>

              {/* Navegação Console */}
              <nav className="flex items-center gap-1 rounded-full border border-white/20 bg-black/50 p-1 backdrop-blur-md">
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playMenuNavigate();
                    setPlaylistFilter("all");
                    setPhase("carousel");
                  }}
                  className={`rounded-full px-4 py-1.5 font-display text-xs font-black italic tracking-wide transition ${
                    phase === "carousel" && playlistFilter === "all"
                      ? "bg-white text-[#090B1A]"
                      : "text-white/80 hover:text-white"
                  }`}
                >
                  DANCE
                </button>
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playMenuNavigate();
                    setPlaylistFilter(
                      playlistFilter === "classics" ? "party" : "classics"
                    );
                    setPhase("carousel");
                  }}
                  className={`rounded-full px-4 py-1.5 font-display text-xs font-black italic tracking-wide transition ${
                    playlistFilter !== "all"
                      ? "bg-[#00E5FF] text-[#090B1A]"
                      : "text-white/80 hover:text-white"
                  }`}
                >
                  PLAYLISTS
                </button>
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playMenuNavigate();
                    setSweatMode((v) => !v);
                  }}
                  className={`flex items-center gap-1 rounded-full px-4 py-1.5 font-display text-xs font-black italic tracking-wide transition ${
                    sweatMode
                      ? "bg-[#A3FF12] text-[#090B1A]"
                      : "text-white/80 hover:text-white"
                  }`}
                >
                  <Flame className="h-3.5 w-3.5" />
                  MODO SWEAT
                </button>
              </nav>
            </div>

            {/* Lado Direito: Dancer Card + Troca Controle + QR + Convidar + Engrenagem */}
            <div className="flex flex-wrap items-center gap-2">
              {localPlayer && (
                <div className="hidden items-center gap-1.5 rounded-full border border-white/20 bg-black/50 px-3 py-1.5 text-xs font-bold backdrop-blur-md md:flex">
                  <User className="h-3.5 w-3.5 text-[#00E5FF]" />
                  <span>{localPlayer.nickname}</span>
                  <span className="font-mono-num text-[10px] text-white/55">
                    · {normalizedCode}
                  </span>
                </div>
              )}

              {localPlayer && (
                <div className="flex items-center rounded-full border border-white/20 bg-black/50 p-1 backdrop-blur-md">
                  {(
                    [
                      { id: "webcam", label: "Webcam", icon: Camera },
                      { id: "mobile", label: "Celular", icon: Smartphone },
                      { id: "spectator", label: "Assistir", icon: Eye },
                    ] as const
                  ).map((item) => {
                    const Icon = item.icon;
                    const active = localPlayer.role === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleSwitchRole(item.id)}
                        className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                          active
                            ? "bg-[#FF2E88] text-white"
                            : "text-white/75 hover:text-white"
                        }`}
                      >
                        <Icon className="h-3 w-3" />
                        <span className="hidden sm:inline">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {localPlayer && (
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playMenuNavigate();
                    setShowPairPopover((v) => !v);
                  }}
                  className="flex items-center gap-1.5 rounded-full border border-white/20 bg-black/50 px-3 py-2 text-xs font-bold text-[#00E5FF] backdrop-blur-md hover:border-[#00E5FF]"
                >
                  <Smartphone className="h-3.5 w-3.5" />
                  QR Celular
                </button>
              )}

              <button
                type="button"
                onClick={handleCopyRoomLink}
                className="flex items-center gap-1.5 rounded-full border border-white/20 bg-black/50 px-3 py-2 text-xs font-bold text-white backdrop-blur-md hover:border-white/50"
              >
                {copiedRoomLink ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#A3FF12]" />
                    Copiado
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Convidar
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  soundEngine.unlock();
                  soundEngine.playMenuNavigate();
                  setShowSettings(true);
                }}
                aria-label="Configurações"
                className="flex h-10 w-10 items-center justify-center rounded-full border border-white/25 bg-black/55 text-white backdrop-blur-md transition hover:rotate-45 hover:border-[#00E5FF]"
              >
                <Settings className="h-4 w-4" />
              </button>
            </div>
          </header>

          {/* Popover QR Code */}
          {showPairPopover && localPlayer && (
            <div className="relative z-20 mx-auto my-2 flex w-full max-w-xl items-center justify-between gap-4 rounded-3xl border border-white/25 bg-[#12162E]/95 p-4 text-white shadow-2xl backdrop-blur-xl">
              <div className="flex items-center gap-4">
                {pairQrDataUrl && (
                  <img
                    src={pairQrDataUrl}
                    alt="QR Code Celular"
                    className="h-24 w-24 rounded-xl bg-white p-1"
                  />
                )}
                <div>
                  <p className="font-display text-sm font-black">
                    Parear Smartphone · Sala {normalizedCode}
                  </p>
                  <p className="text-xs text-white/65">
                    Abra no Safari (iOS) ou Chrome (Android):
                  </p>
                  <code className="font-mono-num mt-1 block text-xs font-bold text-[#00E5FF]">
                    {`/play/${normalizedCode}?playerId=${localPlayer.id}`}
                  </code>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  soundEngine.playMenuBack();
                  setShowPairPopover(false);
                }}
                className="rounded-full p-2 text-white/60 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

      {secretBanner && (
        <div className="pointer-events-none fixed inset-x-0 top-16 z-50 flex justify-center px-4">
          <div className="-skew-x-12 animate-pulse rounded-2xl border-2 border-white bg-gradient-to-r from-[#FFD426] via-[#FF2E88] to-[#A855F7] px-8 py-3 font-display text-base font-black italic tracking-wider text-white shadow-[0_0_50px_rgba(255,212,38,0.85)] sm:text-xl">
            <span className="block skew-x-12 drop-shadow">{secretBanner}</span>
          </div>
        </div>
      )}

      {/* Conteúdo Principal */}
          {phase === "carousel" && (
            <SongCarousel
              songs={songs}
              selectedSongId={selectedSong?.id ?? null}
              loading={songsLoading}
              sweatMode={sweatMode}
              musicVolume={volumes.music}
              playlistFilter={playlistFilter}
              unlockedSecrets={unlockedSecrets}
              onUnlockSecret={handleUnlockSecretLocal}
              onChangePlaylistFilter={setPlaylistFilter}
              onSelectSong={(song) => {
                setSelectedSongId(song.id);
                if (!song.videoUrl.startsWith("blob:")) {
                  realtime.broadcastSongSelect(song.id, song);
                }
              }}
              onDanceNow={(song) => {
                setSelectedSongId(song.id);
                if (!song.videoUrl.startsWith("blob:")) {
                  realtime.broadcastSongSelect(song.id, song);
                }
                setPhase("coach-select");
              }}
              onOpenDownloader={
                localToolsAvailable ? () => setShowDownloader(true) : undefined
              }
              onOpenReplaceVideo={
                localToolsAvailable
                  ? (song) => setReplaceVideoTarget(song)
                  : undefined
              }
              fetchLeaderboard={realtime.fetchSongLeaderboard}
            />
          )}

          {phase === "coach-select" && selectedSong && (
            <CoachSelectScreen
              song={selectedSong}
              players={realtime.players}
              localPlayerId={localPlayer?.id ?? null}
              onSelectCoach={(coachIndex) => {
                if (localPlayer) {
                  setLocalPlayer({ ...localPlayer, coachIndex });
                  realtime.broadcastCoachSelect(localPlayer.id, coachIndex);
                }
              }}
              onBack={() => setPhase("carousel")}
              onStartCountdown={handleStartMatch}
            />
          )}
        </div>
      )}

      {/* Palco Oficial 100% Viewport durante a música */}
      {phase === "playing" && selectedSong && (
        <DanceStage
          song={selectedSong}
          poseTrack={selectedPoseTrack}
          isPlaying={isPlaying}
          sweatMode={sweatMode}
          musicVolume={volumes.music}
          playbackStartAtHostMs={playbackStartAtHostMs}
          getHostNowMs={clockSync.getHostNowMs}
          clockOffsetMs={clockSync.offsetMs}
          clockRttMs={clockSync.rttMs}
          isHost={realtime.isHost}
          players={realtime.players}
          localPlayerId={localPlayer?.id ?? null}
          localStream={webcamTracker.stream}
          overlayCanvasRef={overlayCanvasRef}
          trackerLoading={webcamTracker.isLoading}
          trackerError={webcamTracker.error}
          trackerFps={webcamTracker.fps}
          trackerEnergy={webcamTracker.energy}
          showSyncDebug={showSyncDebug}
          showExtraOverlays={showExtraOverlays}
          liveTelemetry={liveTelemetry}
          livekitToken={livekitCreds.token}
          livekitUrl={livekitCreds.url}
          onLivekitStreamReady={setLivekitStream}
          floatingReactions={floatingReactions}
          clipMode={clipMode}
          onToggleClipMode={() => setClipMode((v) => !v)}
          onStopMatch={() => {
            realtime.broadcastPlaybackStop();
            handleSongFinished();
          }}
          onTimeUpdateMs={handleStageTimeUpdate}
          onVideoDurationResolved={handleVideoDurationResolved}
          onSongFinished={handleSongFinished}
          chatDrawer={
            <PartyChat
              messages={realtime.messages}
              disabled={!localPlayer}
              onSendMessage={(text) => {
                void realtime.sendChatMessage(text, "chat");
              }}
              onSendReaction={(key, label) => {
                void realtime.sendChatMessage(label, "reaction", key);
              }}
            />
          }
        />
      )}

      {/* Pódio Oficial */}
      {phase === "podium" && selectedSong && (
        <PodiumModal
          song={selectedSong}
          players={realtime.players}
          sweatMode={sweatMode}
          clipMode={clipMode}
          onToggleClipMode={() => setClipMode((v) => !v)}
          onPlayAgain={handleStartMatch}
          onNextSong={handleNextSong}
          onBackToMenu={() => setPhase("carousel")}
          fetchLeaderboard={realtime.fetchSongLeaderboard}
        />
      )}

      {/* Modal Configurações (Engrenagem) */}
      {showSettings && localPlayer && (
        <SettingsModal
          volumes={volumes}
          sweatMode={sweatMode}
          showSyncDebug={showSyncDebug}
          showExtraOverlays={showExtraOverlays}
          syncOffsetMs={syncOffsetMs}
          selectedSongTitle={selectedSong?.title ?? null}
          nickname={localPlayer.nickname}
          onUpdateVolumes={(patch) => soundEngine.setVolumes(patch)}
          onToggleSweatMode={() => setSweatMode((v) => !v)}
          onToggleSyncDebug={() =>
            setShowSyncDebug((v) => {
              const next = !v;
              if (typeof window !== "undefined") {
                window.localStorage.setItem(
                  "justparty_sync_debug",
                  next ? "1" : "0"
                );
              }
              if (!next) setLiveTelemetry(null);
              return next;
            })
          }
          onToggleExtraOverlays={() =>
            setShowExtraOverlays((v) => {
              const next = !v;
              if (typeof window !== "undefined") {
                window.localStorage.setItem(
                  "justparty_extra_overlays",
                  next ? "1" : "0"
                );
              }
              return next;
            })
          }
          onChangeSyncOffsetMs={(ms) => {
            const clamped = Math.max(-400, Math.min(400, Math.round(ms)));
            setSyncOffsetMs(clamped);
            evaluatorRef.current.setSyncOffsetMs(clamped);
            if (typeof window !== "undefined") {
              window.localStorage.setItem(
                "justparty_sync_offset_ms",
                String(clamped)
              );
            }
          }}
          onOpenReplaceVideo={
            localToolsAvailable &&
            selectedSong &&
            !selectedSong.videoUrl.startsWith("blob:")
              ? () => setReplaceVideoTarget(selectedSong)
              : undefined
          }
          onUpdateNickname={(name) => {
            window.sessionStorage.setItem("justparty_nickname", name);
            setLocalPlayer({ ...localPlayer, nickname: name });
          }}
          onRescanSongs={() => void loadSongs()}
          onPickLocalVideo={handlePickLocalVideo}
          onOpenCustomJson={() => setShowCustomModal(true)}
          onClose={() => setShowSettings(false)}
        />
      )}

      {/* Modal Baixar Qualquer Música do Just Dance */}
      {showDownloader && (
        <SongDownloaderModal
          onSuccess={(slug) => {
            setShowDownloader(false);
            void loadSongs(slug);
          }}
          onClose={() => setShowDownloader(false)}
        />
      )}

      {/* Modal Trocar Vídeo por Link do YouTube */}
      {replaceVideoTarget && (
        <ReplaceVideoModal
          song={replaceVideoTarget}
          onSuccess={(slug) => {
            poseTrackCacheRef.current.clear();
            setReplaceVideoTarget(null);
            void loadSongs(slug);
          }}
          onClose={() => setReplaceVideoTarget(null)}
        />
      )}

      {/* Modal Importar JSON UbiArt (acessado via Engrenagem) */}
      {showCustomModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#090B1A]/80 p-4 backdrop-blur-md">
          <form
            onSubmit={handleImportCustomSong}
            className="w-full max-w-lg space-y-4 rounded-[28px] border border-white/20 bg-[#12162E] p-6 text-white"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-black italic">
                Importar Mapa UbiArt JSON
              </h2>
              <button
                type="button"
                onClick={() => setShowCustomModal(false)}
                className="text-white/60 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <textarea
              rows={8}
              value={customJsonDraft}
              onChange={(e) => setCustomJsonDraft(e.target.value)}
              placeholder={`{\n  "title": "Minha Coreografia",\n  "bpm": 128,\n  "durationMs": 180000,\n  "videoUrl": "/songs/MinhaMusica/video.mp4"\n}`}
              className="font-mono-num w-full rounded-xl border border-white/15 bg-black/40 p-3 text-xs text-white outline-none focus:border-[#00E5FF]"
            />
            {customJsonError && (
              <p className="text-xs text-red-400">{customJsonError}</p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCustomModal(false)}
                className="rounded-full border border-white/20 px-4 py-2 text-xs text-white/75"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="rounded-full bg-[#00E5FF] px-5 py-2 font-display text-xs font-black text-[#090B1A]"
              >
                Carregar Mapa
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
