"use client";

import { useEffect, useRef } from "react";
import {
  LiveKitRoom,
  VideoTrack,
  isTrackReference,
  useLocalParticipant,
  useTracks,
  type TrackReference,
} from "@livekit/components-react";
import { Track } from "livekit-client";
import {
  Camera,
  Smartphone,
  Star,
  Wifi,
  AlertCircle,
} from "lucide-react";
import {
  OFFICIAL_RATING_STYLE,
  type LiveSyncTelemetry,
  type RoomPlayer,
} from "@/lib/dance-engine/types";

interface WebcamGridProps {
  players: RoomPlayer[];
  localPlayerId: string | null;
  localStream: MediaStream | null;
  overlayCanvasRef?: React.RefObject<HTMLCanvasElement | null>;
  trackerLoading?: boolean;
  trackerError?: string | null;
  trackerFps?: number;
  trackerEnergy?: number;
  showSyncDebug?: boolean;
  liveTelemetry?: LiveSyncTelemetry | null;
  livekitToken: string | null;
  livekitUrl: string | null;
  onLivekitStreamReady?: (stream: MediaStream | null) => void;
  clipMode?: boolean;
}

function getSyncDebugColor(pct: number, blocked: boolean): string {
  if (blocked || pct < 40) return "#FF3355";
  if (pct >= 82) return "#22FF66";
  if (pct >= 68) return "#00B8FF";
  if (pct >= 54) return "#FFE600";
  return "#B84DFF";
}

function PlayerCard({
  player,
  slotLabel,
  isLocal,
  localStream,
  overlayCanvasRef,
  remoteTrackRef,
  trackerLoading,
  trackerError,
  trackerFps,
  trackerEnergy,
  showSyncDebug,
  liveTelemetry,
  compact,
}: {
  player: RoomPlayer;
  slotLabel: string;
  isLocal: boolean;
  localStream: MediaStream | null;
  overlayCanvasRef?: React.RefObject<HTMLCanvasElement | null>;
  remoteTrackRef?: TrackReference;
  trackerLoading?: boolean;
  trackerError?: string | null;
  trackerFps?: number;
  trackerEnergy?: number;
  showSyncDebug?: boolean;
  liveTelemetry?: LiveSyncTelemetry | null;
  compact: boolean;
}) {
  const localVideoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (!isLocal || !localVideoRef.current) return;
    if (localStream && localVideoRef.current.srcObject !== localStream) {
      localVideoRef.current.srcObject = localStream;
      void localVideoRef.current.play().catch(() => undefined);
    }
  }, [isLocal, localStream]);

  const isRecentRating =
    player.latestRating &&
    player.latestRatingAt &&
    Date.now() - player.latestRatingAt < 1200;

  const activeRatingColor =
    isRecentRating && player.latestRating
      ? OFFICIAL_RATING_STYLE[player.latestRating].color
      : null;

  const auraColor = activeRatingColor ?? player.color;

  return (
    <div
      className="relative flex flex-col overflow-hidden rounded-2xl border-2 bg-black/75 backdrop-blur-md transition-all duration-200"
      style={{
        borderColor: auraColor,
        boxShadow: activeRatingColor
          ? `0 0 28px ${activeRatingColor}AA, inset 0 0 22px ${activeRatingColor}55`
          : `0 0 18px ${player.color}44`,
      }}
    >
      <div className="relative aspect-video w-full overflow-hidden bg-[#0B0E20]">
        {isLocal && player.role === "webcam" && localStream ? (
          <>
            <video
              ref={localVideoRef}
              muted
              playsInline
              className="h-full w-full -scale-x-100 object-cover"
            />
            {overlayCanvasRef && (
              <canvas
                ref={overlayCanvasRef}
                width={320}
                height={180}
                className="pointer-events-none absolute inset-0 h-full w-full"
              />
            )}
            {/* Aura neon reativa estilo Kinect pulsando na cor da nota */}
            {activeRatingColor && (
              <div
                key={`aura-${player.latestRatingAt}`}
                className="pointer-events-none absolute inset-0 animate-pulse rounded-xl"
                style={{
                  boxShadow: `inset 0 0 36px ${activeRatingColor}88`,
                  background: `radial-gradient(circle at center, transparent 52%, ${activeRatingColor}33 100%)`,
                }}
              />
            )}
          </>
        ) : !isLocal && remoteTrackRef ? (
          <VideoTrack
            trackRef={remoteTrackRef}
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1 p-2 text-center">
            {player.role === "mobile" ? (
              <>
                <Smartphone
                  className="h-5 w-5"
                  style={{ color: player.color }}
                />
                <span className="text-[10px] font-bold text-white/80">
                  {player.mobilePaired ? "Celular 30Hz" : "QR Pendente"}
                </span>
              </>
            ) : (
              <>
                <Camera className="h-5 w-5" style={{ color: player.color }} />
                <span className="text-[10px] text-white/70">
                  {isLocal && trackerLoading
                    ? "Carregando Pose..."
                    : isLocal && trackerError
                      ? "Câmera off"
                      : "Webcam"}
                </span>
              </>
            )}
          </div>
        )}

        <div className="absolute left-1.5 right-1.5 top-1.5 flex items-center justify-between gap-1">
          <span
            className="rounded px-1.5 py-0.5 text-[9px] font-black uppercase text-[#090B1A]"
            style={{ backgroundColor: player.color }}
          >
            {slotLabel} {player.nickname}
          </span>

          {!compact && isLocal && player.role === "webcam" && (
            <span className="font-mono-num rounded bg-black/75 px-1.5 py-0.5 text-[9px] text-[#A3FF12]">
              {trackerFps ? `${trackerFps}fps` : "Pose"} ·{" "}
              {(trackerEnergy ?? 0).toFixed(1)}
            </span>
          )}

          {player.role === "mobile" && (
            <span
              className={`flex items-center gap-0.5 rounded bg-black/75 px-1 py-0.5 text-[9px] ${
                player.mobilePaired ? "text-[#A3FF12]" : "text-white/60"
              }`}
            >
              <Wifi className="h-2.5 w-2.5" />
              {player.mobilePaired ? "30Hz" : "QR"}
            </span>
          )}
        </div>

        {isRecentRating && player.latestRating && (
          <div
            key={player.latestRatingAt}
            className="animate-rating-pop pointer-events-none absolute inset-x-0 bottom-1.5 text-center font-display text-base font-black italic drop-shadow-[0_2px_8px_rgba(0,0,0,0.95)]"
            style={{
              color: OFFICIAL_RATING_STYLE[player.latestRating].color,
            }}
          >
            {OFFICIAL_RATING_STYLE[player.latestRating].label}
          </div>
        )}

        {isLocal &&
          showSyncDebug &&
          liveTelemetry &&
          player.role === "webcam" && (
            <div className="pointer-events-none absolute bottom-1.5 left-1.5 right-1.5 flex items-center justify-between gap-1 rounded-lg border border-white/15 bg-black/80 px-2 py-1 backdrop-blur-sm">
              <div className="flex items-center gap-1.5">
                <span
                  className="font-mono-num text-xs font-black"
                  style={{
                    color: getSyncDebugColor(
                      liveTelemetry.similarityPct,
                      liveTelemetry.isStillBlocked
                    ),
                  }}
                >
                  {liveTelemetry.similarityPct}%
                </span>
                <span className="text-[9px] font-bold uppercase tracking-wider text-white/80">
                  {liveTelemetry.isStillBlocked
                    ? "PARADO · X"
                    : !liveTelemetry.coachActive
                      ? "PAUSA"
                      : `POSE ${liveTelemetry.posePct}% · DIR ${liveTelemetry.dirPct}%`}
                </span>
              </div>
              <span className="font-mono-num text-[9px] text-white/55">
                v={((trackerEnergy ?? 0)).toFixed(1)}
              </span>
            </div>
          )}

        {isLocal && trackerError && player.role === "webcam" && (
          <div className="absolute inset-x-1.5 bottom-1.5 flex items-center gap-1 rounded bg-red-950/90 px-1.5 py-0.5 text-[9px] text-red-200">
            <AlertCircle className="h-3 w-3 shrink-0" />
            <span className="truncate">{trackerError}</span>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between px-2.5 py-1.5">
        <div className="flex items-center gap-0.5">
          {[1, 2, 3, 4, 5].map((idx) => (
            <Star
              key={idx}
              className={`h-3 w-3 ${
                player.stars >= idx
                  ? "fill-[#FFD426] text-[#FFD426]"
                  : "text-white/25"
              }`}
            />
          ))}
        </div>
        <span className="font-mono-num text-xs font-black text-white">
          {player.score.toLocaleString("pt-BR")}
        </span>
      </div>
    </div>
  );
}

function LiveKitSyncedCards({
  dancers,
  localPlayerId,
  localStream,
  overlayCanvasRef,
  trackerLoading,
  trackerError,
  trackerFps,
  trackerEnergy,
  showSyncDebug,
  liveTelemetry,
  onLivekitStreamReady,
  compact,
}: {
  dancers: RoomPlayer[];
  localPlayerId: string | null;
  localStream: MediaStream | null;
  overlayCanvasRef?: React.RefObject<HTMLCanvasElement | null>;
  trackerLoading?: boolean;
  trackerError?: string | null;
  trackerFps?: number;
  trackerEnergy?: number;
  showSyncDebug?: boolean;
  liveTelemetry?: LiveSyncTelemetry | null;
  onLivekitStreamReady?: (stream: MediaStream | null) => void;
  compact: boolean;
}) {
  const { cameraTrack } = useLocalParticipant();
  const remoteTracks = useTracks([Track.Source.Camera], {
    onlySubscribed: false,
  })
    .filter(isTrackReference)
    .filter((t) => !t.participant.isLocal);

  useEffect(() => {
    const lkMediaStream = cameraTrack?.track?.mediaStream ?? null;
    if (lkMediaStream) {
      onLivekitStreamReady?.(lkMediaStream);
    }
  }, [cameraTrack, onLivekitStreamReady]);

  return (
    <>
      {dancers.map((player, idx) => {
        const remoteMatch = remoteTracks.find(
          (t) => t.participant.identity === player.id
        );
        return (
          <PlayerCard
            key={player.id}
            player={player}
            slotLabel={`P${player.slotNumber ?? idx + 1}`}
            isLocal={player.id === localPlayerId}
            localStream={localStream}
            overlayCanvasRef={overlayCanvasRef}
            remoteTrackRef={remoteMatch}
            trackerLoading={trackerLoading}
            trackerError={trackerError}
            trackerFps={trackerFps}
            trackerEnergy={trackerEnergy}
            showSyncDebug={showSyncDebug}
            liveTelemetry={liveTelemetry}
            compact={compact}
          />
        );
      })}
    </>
  );
}

export function WebcamGrid({
  players,
  localPlayerId,
  localStream,
  overlayCanvasRef,
  trackerLoading,
  trackerError,
  trackerFps,
  trackerEnergy,
  showSyncDebug,
  liveTelemetry,
  livekitToken,
  livekitUrl,
  onLivekitStreamReady,
}: WebcamGridProps) {
  const dancers = players.filter((p) => p.role !== "spectator");
  const localPlayer = players.find((p) => p.id === localPlayerId);

  if (dancers.length === 0) {
    return null;
  }

  // Escala automaticamente para suportar 6+ jogadores sem invadir o palco
  const compact = dancers.length >= 3;
  const gridCols = dancers.length >= 3 ? "grid-cols-2" : "grid-cols-1";

  if (livekitToken && livekitUrl) {
    return (
      <LiveKitRoom
        token={livekitToken}
        serverUrl={livekitUrl}
        connect={true}
        audio={false}
        video={localPlayer?.role === "webcam"}
        className={`grid gap-2 ${gridCols}`}
      >
        <LiveKitSyncedCards
          dancers={dancers}
          localPlayerId={localPlayerId}
          localStream={localStream}
          overlayCanvasRef={overlayCanvasRef}
          trackerLoading={trackerLoading}
          trackerError={trackerError}
          trackerFps={trackerFps}
          trackerEnergy={trackerEnergy}
          showSyncDebug={showSyncDebug}
          liveTelemetry={liveTelemetry}
          onLivekitStreamReady={onLivekitStreamReady}
          compact={compact}
        />
      </LiveKitRoom>
    );
  }

  return (
    <div className={`grid gap-2 ${gridCols}`}>
      {dancers.map((player, idx) => (
        <PlayerCard
          key={player.id}
          player={player}
          slotLabel={`P${player.slotNumber ?? idx + 1}`}
          isLocal={player.id === localPlayerId}
          localStream={localStream}
          overlayCanvasRef={overlayCanvasRef}
          trackerLoading={trackerLoading}
          trackerError={trackerError}
          trackerFps={trackerFps}
          trackerEnergy={trackerEnergy}
          showSyncDebug={showSyncDebug}
          liveTelemetry={liveTelemetry}
          compact={compact}
        />
      ))}
    </div>
  );
}
