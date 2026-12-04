"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Sparkles,
  Play,
  Users,
  Volume2,
  VolumeX,
  Music2,
  ArrowRight,
} from "lucide-react";
import type { UbiArtSong } from "@/lib/dance-engine/types";
import { soundEngine } from "@/lib/audio/sfx";

function generateRoomCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let result = "";
  for (let i = 0; i < 5; i++) {
    result += chars[Math.floor(Math.random() * chars.length)];
  }
  return result;
}

export function HomeLanding() {
  const router = useRouter();
  const [nickname, setNickname] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [showJoinPanel, setShowJoinPanel] = useState(false);
  const [muted, setMuted] = useState(false);
  const [songsPreview, setSongsPreview] = useState<UbiArtSong[]>([]);

  useEffect(() => {
    let active = true;
    fetch("/api/songs", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { songs?: UbiArtSong[] }) => {
        if (!active) return;
        const list = Array.isArray(d.songs)
          ? d.songs.filter((s) => !s.secret)
          : [];
        setSongsPreview(list);
      })
      .catch(() => undefined);

    return () => {
      active = false;
      soundEngine.stopMenuTheme();
    };
  }, []);

  const handlePressToDance = () => {
    soundEngine.unlock();
    soundEngine.playMenuConfirm();
    if (!muted) {
      soundEngine.startMenuTheme();
    }
    const cleanNick = nickname.trim() || "Dançarino";
    window.sessionStorage.setItem("justparty_nickname", cleanNick);
    router.push("/room/DEMO1");
  };

  const handleJoinOrCreate = (code: string) => {
    soundEngine.unlock();
    soundEngine.playMenuConfirm();
    const cleanNick = nickname.trim() || "Dançarino";
    window.sessionStorage.setItem("justparty_nickname", cleanNick);
    const target = code.trim().toUpperCase() || generateRoomCode();
    router.push(`/room/${encodeURIComponent(target)}`);
  };

  return (
    <main className="relative flex min-h-screen flex-col justify-between overflow-hidden bg-[#080B1C] text-white">
      {/* Vídeo/Mosaico luminoso de fundo estilo console */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        {songsPreview[0] && (
          <video
            src={`${songsPreview[0].videoUrl}#t=22`}
            autoPlay
            loop
            muted
            playsInline
            className="h-full w-full scale-105 object-cover opacity-35 blur-sm"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-br from-[#080B1C]/85 via-[#1A1040]/70 to-[#080B1C]/90" />
        <div
          className="animate-jd-wave absolute -left-32 -top-32 h-[560px] w-[560px] rounded-full opacity-55 blur-[120px]"
          style={{
            background: "radial-gradient(circle, #00E5FF 0%, transparent 70%)",
          }}
        />
        <div
          className="animate-jd-wave absolute -bottom-36 -right-24 h-[620px] w-[620px] rounded-full opacity-55 blur-[120px]"
          style={{
            animationDelay: "-4s",
            background: "radial-gradient(circle, #FF2E88 0%, transparent 70%)",
          }}
        />
      </div>

      {/* Topo Console */}
      <header className="relative z-10 mx-auto flex w-full max-w-6xl items-center justify-between px-6 py-5">
        <div className="flex items-center gap-2 rounded-full border border-white/25 bg-black/45 px-4 py-1.5 backdrop-blur-md">
          <Music2 className="h-4 w-4 text-[#00E5FF]" />
          <span className="text-xs font-extrabold">
            {songsPreview.length > 0
              ? `${songsPreview.length} Músicas no Catálogo`
              : "Carregando catálogo..."}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const next = !muted;
              setMuted(next);
              soundEngine.setMuted(next);
              if (!next) {
                soundEngine.unlock();
                soundEngine.startMenuTheme();
              }
            }}
            aria-label={muted ? "Ativar música" : "Silenciar"}
            className="flex h-10 w-10 items-center justify-center rounded-full border border-white/25 bg-black/45 text-white backdrop-blur-md hover:border-white"
          >
            {muted ? (
              <VolumeX className="h-4 w-4 text-[#FF2E88]" />
            ) : (
              <Volume2 className="h-4 w-4 text-[#00E5FF]" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              soundEngine.unlock();
              soundEngine.playMenuNavigate();
              setShowJoinPanel((v) => !v);
            }}
            className="flex items-center gap-1.5 rounded-full border border-white/25 bg-black/45 px-4 py-2 text-xs font-extrabold text-white backdrop-blur-md hover:border-[#00E5FF]"
          >
            <Users className="h-3.5 w-3.5 text-[#00E5FF]" />
            Sala Multiplayer (6+ Jogadores)
          </button>
        </div>
      </header>

      {/* Emblema Central JUST DANCE */}
      <section className="relative z-10 mx-auto flex max-w-5xl flex-col items-center px-6 py-6 text-center">
        {songsPreview.length > 0 && (
          <div className="mb-6 flex items-center justify-center -space-x-3">
            {songsPreview.slice(0, 7).map((song, idx) => (
              <div
                key={song.id}
                className="h-14 w-20 overflow-hidden rounded-2xl border-2 border-white/90 shadow-xl sm:h-16 sm:w-24"
                style={{
                  transform: `rotate(${(idx - 3) * 3.5}deg)`,
                }}
              >
                {song.coverUrl ? (
                  <img
                    src={song.coverUrl}
                    alt={song.title}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div
                    className="h-full w-full"
                    style={{ backgroundColor: song.accentColor }}
                  />
                )}
              </div>
            ))}
          </div>
        )}

        <div className="animate-jd-logo select-none">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/30 bg-white/15 px-4 py-1 text-[11px] font-black uppercase tracking-[0.25em] text-[#FFD426] backdrop-blur-md">
            <Sparkles className="h-3.5 w-3.5" />
            Just Dance+ Party · Até 6+ Players
          </div>

          <h1 className="font-display mt-3 bg-gradient-to-r from-[#00E5FF] via-[#FFFFFF] to-[#FF2E88] bg-clip-text text-6xl font-black italic tracking-tight text-transparent drop-shadow-[0_12px_36px_rgba(0,229,255,0.35)] sm:text-8xl">
            JUST DANCE
          </h1>
        </div>

        <p className="mt-3 max-w-xl text-sm font-semibold text-white/75 sm:text-base">
          Dance pela Webcam ou Celular com seus amigos. Placar simultâneo, Gold
          Moves, Modo Sweat e pódio oficial.
        </p>

        <div className="mt-8 flex flex-col items-center gap-4">
          <button
            type="button"
            onClick={handlePressToDance}
            className="group -skew-x-12 rounded-2xl border-2 border-white/85 bg-gradient-to-r from-[#FF2E88] via-[#FF5E3A] to-[#FFD426] px-12 py-4 font-display text-2xl font-black italic tracking-wider text-white shadow-[0_20px_50px_rgba(255,46,136,0.5)] transition-transform hover:scale-105 active:scale-95 sm:text-3xl"
          >
            <span className="flex skew-x-12 items-center gap-3">
              <Play className="h-7 w-7 fill-white" />
              APERTE PARA DANÇAR
            </span>
          </button>

          <input
            type="text"
            maxLength={18}
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
            placeholder="Seu Dancer Card (ex.: NeonStar)"
            className="w-72 rounded-full border border-white/25 bg-black/45 px-5 py-2.5 text-center text-sm font-semibold text-white placeholder-white/45 backdrop-blur-md outline-none focus:border-[#00E5FF]"
          />
        </div>

        {showJoinPanel && (
          <div className="mt-6 w-full max-w-md rounded-3xl border border-white/20 bg-[#12162E]/90 p-5 shadow-2xl backdrop-blur-xl">
            <div className="flex flex-col gap-3">
              <button
                type="button"
                onClick={() => handleJoinOrCreate("")}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#00E5FF] px-4 py-3 font-display text-sm font-black text-[#080B1C] transition hover:bg-[#38EDFF]"
              >
                Criar Nova Sala Privada
                <ArrowRight className="h-4 w-4" />
              </button>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleJoinOrCreate(joinCode);
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  maxLength={10}
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="CÓDIGO DA SALA"
                  className="font-mono-num flex-1 rounded-2xl border border-white/20 bg-black/40 px-4 py-2.5 text-sm font-bold uppercase tracking-widest text-white outline-none focus:border-[#FF2E88]"
                />
                <button
                  type="submit"
                  className="rounded-2xl bg-[#FF2E88] px-5 py-2.5 font-display text-sm font-black text-white hover:bg-[#ff4796]"
                >
                  Entrar
                </button>
              </form>
            </div>
          </div>
        )}
      </section>

      <footer className="relative z-10 mx-auto flex w-full max-w-6xl items-center justify-between px-6 py-4 text-xs font-semibold text-white/55">
        <span>Webcam (MediaPipe Pose) · Celular (DeviceMotion 30Hz)</span>
        <span>LiveKit WebRTC + Supabase Sync</span>
      </footer>
    </main>
  );
}
