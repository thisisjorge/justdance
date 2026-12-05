"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Flame,
  Plus,
  Search,
  Sparkles,
  Trophy,
  Users,
  Video,
  Volume2,
  VolumeX,
} from "lucide-react";
import type { LeaderboardEntry, UbiArtSong } from "@/lib/dance-engine/types";
import { soundEngine } from "@/lib/audio/sfx";

export type PlaylistFilter =
  | "all"
  | "classics"
  | "party"
  | "sweat"
  | "groups"
  | "secret-bostologia";

interface SongCarouselProps {
  songs: UbiArtSong[];
  selectedSongId: string | null;
  loading: boolean;
  sweatMode: boolean;
  musicVolume: number;
  playlistFilter: PlaylistFilter;
  unlockedSecrets: string[];
  onUnlockSecret: (code: string) => void;
  onChangePlaylistFilter: (filter: PlaylistFilter) => void;
  onSelectSong: (song: UbiArtSong) => void;
  onDanceNow: (song: UbiArtSong) => void;
  onOpenDownloader?: () => void;
  onOpenReplaceVideo?: (song: UbiArtSong) => void;
  fetchLeaderboard: (songId: string) => Promise<LeaderboardEntry[]>;
}

function DifficultyBars({ level = 2 }: { level?: number }) {
  return (
    <div className="flex items-end gap-1" title={`Dificuldade ${level}/4`}>
      {[1, 2, 3, 4].map((bar) => (
        <span
          key={bar}
          className="w-1.5 rounded-full"
          style={{
            height: `${7 + bar * 4}px`,
            backgroundColor: bar <= level ? "#FFD426" : "rgba(255,255,255,0.28)",
          }}
        />
      ))}
    </div>
  );
}

/**
 * Menu Principal & Catálogo Imersivo Estilo Console (Just Dance 2020–2022 / JD+):
 * - Vídeo preview da música selecionada em tela cheia no fundo com áudio do refrão
 * - Informações heróicas à esquerda + botão inclinado icônico "DANCE"
 * - Carrossel horizontal na parte inferior com busca e filtros de playlist
 */
export function SongCarousel({
  songs,
  selectedSongId,
  loading,
  sweatMode,
  musicVolume,
  playlistFilter,
  unlockedSecrets,
  onUnlockSecret,
  onChangePlaylistFilter,
  onSelectSong,
  onDanceNow,
  onOpenDownloader,
  onOpenReplaceVideo,
  fetchLeaderboard,
}: SongCarouselProps) {
  const bgVideoRef = useRef<HTMLVideoElement | null>(null);
  const bgPreviewAudioRef = useRef<HTMLAudioElement | null>(null);
  const stripRef = useRef<HTMLDivElement | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [previewMuted, setPreviewMuted] = useState(false);
  const [topRecords, setTopRecords] = useState<
    Record<string, LeaderboardEntry | null>
  >({});

  // Apenas músicas visíveis (secretas ficam ocultas até desbloqueio do código)
  const visiblePool = useMemo(
    () =>
      songs.filter(
        (s) =>
          !s.secret ||
          unlockedSecrets.includes((s.secretCode ?? "bostologia").toLowerCase())
      ),
    [songs, unlockedSecrets]
  );

  const hasBostologiaUnlocked = unlockedSecrets.includes("bostologia");

  // Gatilho do Easter Egg: digitar "bostologia" desbloqueia o pack, limpa a busca e abre a aba PACK BOSTOLOGIA
  useEffect(() => {
    const clean = searchQuery.trim().toLowerCase();
    if (clean === "bostologia") {
      if (!hasBostologiaUnlocked) {
        onUnlockSecret("bostologia");
      }
      onChangePlaylistFilter("secret-bostologia");
      setSearchQuery("");
      const firstSecret = songs.find(
        (s) => s.secret && (s.secretCode ?? "").toLowerCase() === "bostologia"
      );
      if (firstSecret && firstSecret.id !== selectedSongId) {
        onSelectSong(firstSecret);
      }
    }
  }, [
    searchQuery,
    hasBostologiaUnlocked,
    onUnlockSecret,
    onChangePlaylistFilter,
    songs,
    selectedSongId,
    onSelectSong,
  ]);

  const filteredSongs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    // Se o usuário digitar "bostologia" na busca, mostra imediatamente todas as faixas do pack secreto
    if (q === "bostologia") {
      return songs.filter(
        (s) => (s.secretCode ?? "").toLowerCase() === "bostologia"
      );
    }

    let list = visiblePool;
    if (playlistFilter === "secret-bostologia") {
      list = visiblePool.filter(
        (s) => (s.secretCode ?? "").toLowerCase() === "bostologia"
      );
    } else if (playlistFilter === "classics") {
      list = list.filter((s) => (s.year ?? 2018) <= 2014);
    } else if (playlistFilter === "party") {
      list = list.filter((s) => s.bpm >= 122);
    } else if (playlistFilter === "sweat") {
      list = list.filter((s) => (s.difficultyLevel ?? 2) >= 3 || s.bpm >= 128);
    } else if (playlistFilter === "groups") {
      list = list.filter((s) => s.coachCount >= 2);
    }

    if (q) {
      list = list.filter(
        (s) =>
          s.title.toLowerCase().includes(q) ||
          s.artist.toLowerCase().includes(q) ||
          (s.secretCode && s.secretCode.toLowerCase().includes(q))
      );
    }
    return list;
  }, [songs, visiblePool, playlistFilter, searchQuery]);

  const activeList = filteredSongs.length > 0 ? filteredSongs : visiblePool;
  const selectedIndex = Math.max(
    0,
    activeList.findIndex((s) => s.id === selectedSongId)
  );
  const selectedSong = activeList[selectedIndex] ?? visiblePool[0] ?? null;

  // Carrega recorde #1 das músicas
  useEffect(() => {
    let active = true;
    async function loadRecords() {
      const entries = await Promise.all(
        songs.slice(0, 30).map(async (s) => {
          const rows = await fetchLeaderboard(s.id);
          return [s.id, rows[0] ?? null] as const;
        })
      );
      if (!active) return;
      const map: Record<string, LeaderboardEntry | null> = {};
      for (const [id, rec] of entries) {
        map[id] = rec;
      }
      setTopRecords(map);
    }
    if (songs.length > 0) {
      void loadRecords();
    }
    return () => {
      active = false;
    };
  }, [songs, fetchLeaderboard]);

  const hasSeparatePreview = Boolean(selectedSong?.previewAudioUrl);

  // Aplica volume do slider de Música no preview de fundo (vídeo ou preview.mp3 dedicado)
  useEffect(() => {
    const targetVol = Math.max(0, Math.min(1, musicVolume * 0.72));
    const shouldMute = previewMuted || musicVolume <= 0.01;
    if (bgVideoRef.current) {
      bgVideoRef.current.volume = targetVol;
      bgVideoRef.current.muted = hasSeparatePreview ? true : shouldMute;
    }
    if (bgPreviewAudioRef.current) {
      bgPreviewAudioRef.current.volume = targetVol;
      bgPreviewAudioRef.current.muted = shouldMute;
    }
  }, [musicVolume, previewMuted, selectedSong?.id, hasSeparatePreview]);

  // Centraliza o card ativo no carrossel inferior
  useEffect(() => {
    if (!stripRef.current || !selectedSong) return;
    const card = stripRef.current.querySelector<HTMLElement>(
      `[data-song-id="${selectedSong.id}"]`
    );
    if (card) {
      card.scrollIntoView({
        behavior: "smooth",
        inline: "center",
        block: "nearest",
      });
    }
  }, [selectedSong?.id]);

  // Navegação por setas do teclado
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (activeList.length === 0) return;
      if (
        document.activeElement?.tagName === "INPUT" ||
        document.activeElement?.tagName === "TEXTAREA"
      ) {
        return;
      }
      if (e.key === "ArrowRight") {
        const next = activeList[(selectedIndex + 1) % activeList.length];
        soundEngine.playMenuNavigate();
        onSelectSong(next);
      } else if (e.key === "ArrowLeft") {
        const prev =
          activeList[(selectedIndex - 1 + activeList.length) % activeList.length];
        soundEngine.playMenuNavigate();
        onSelectSong(prev);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activeList, selectedIndex, onSelectSong]);

  const stepSong = (delta: -1 | 1) => {
    if (activeList.length === 0) return;
    const nextIdx =
      (selectedIndex + delta + activeList.length) % activeList.length;
    soundEngine.playMenuNavigate();
    onSelectSong(activeList[nextIdx]);
  };

  if (!selectedSong) {
    return (
      <div className="relative z-20 mx-auto my-auto flex max-w-xl flex-col items-center rounded-[28px] border border-white/25 bg-[#12162E]/85 p-10 text-center text-white backdrop-blur-xl">
        <p className="font-display text-2xl font-black italic">
          {loading
            ? "CARREGANDO CATÁLOGO JUST DANCE..."
            : "Nenhuma música carregada"}
        </p>
        <p className="mt-2 text-sm text-white/70">
          Clique abaixo para baixar qualquer música do Just Dance diretamente
          para o jogo.
        </p>
        {onOpenDownloader && (
          <button
            type="button"
            onClick={onOpenDownloader}
            className="mt-6 flex items-center gap-2 rounded-full bg-gradient-to-r from-[#FF2E88] to-[#FF7A00] px-7 py-3.5 font-display text-sm font-black text-white shadow-lg"
          >
            <Plus className="h-4 w-4" />
            Baixar Música Agora
          </button>
        )}
      </div>
    );
  }

  const topRec = topRecords[selectedSong.id];
  const diffLevel =
    selectedSong.difficultyLevel ??
    (selectedSong.difficulty === "Fácil"
      ? 1
      : selectedSong.difficulty === "Médio"
        ? 2
        : selectedSong.difficulty === "Intenso"
          ? 3
          : 4);
  const estimatedKcal = Math.round(
    (selectedSong.durationMs / 60000) * (diffLevel * 12 + selectedSong.bpm * 0.14)
  );
  const coachLabel =
    selectedSong.coachCount === 1
      ? "SOLO"
      : selectedSong.coachCount === 2
        ? "DUETO"
        : selectedSong.coachCount === 3
          ? "TRIO"
          : "QUARTETO";

  return (
    <>
      {/* FUNDO EM TELA CHEIA: Vídeo preview da música selecionada tocando no refrão */}
      <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#090B1A]">
        <video
          ref={bgVideoRef}
          key={selectedSong.videoUrl}
          src={`${selectedSong.videoUrl}#t=24`}
          autoPlay
          loop
          playsInline
          muted={hasSeparatePreview ? true : previewMuted || musicVolume <= 0.01}
          poster={selectedSong.coverUrl ?? undefined}
          className="h-full w-full scale-[1.03] object-cover opacity-80 transition-opacity duration-500"
        />
        {selectedSong.previewAudioUrl && (
          <audio
            ref={bgPreviewAudioRef}
            key={selectedSong.previewAudioUrl}
            src={selectedSong.previewAudioUrl}
            autoPlay
            loop
            muted={previewMuted || musicVolume <= 0.01}
          />
        )}

        {/* Gradiente estilo console Just Dance tintado pelas cores da música */}
        <div
          className="absolute inset-0 transition-colors duration-700"
          style={{
            background: `linear-gradient(105deg, rgba(9,11,26,0.92) 0%, rgba(9,11,26,0.52) 48%, rgba(9,11,26,0.35) 100%)`,
          }}
        />
        <div
          className="absolute inset-0 opacity-45 mix-blend-screen transition-colors duration-700"
          style={{
            background: `radial-gradient(circle at 80% 25%, ${selectedSong.accentColor}55 0%, transparent 55%), radial-gradient(circle at 15% 80%, ${
              selectedSong.secondaryColor ?? "#00E5FF"
            }44 0%, transparent 50%)`,
          }}
        />
        <div className="absolute inset-x-0 bottom-0 h-72 bg-gradient-to-t from-[#070914] via-[#070914]/80 to-transparent" />
      </div>

      {/* CONTEÚDO PRINCIPAL SOBRE O VÍDEO DE FUNDO */}
      <div className="relative z-10 flex flex-1 flex-col justify-between gap-4 pt-2">
        {/* Área Heróica da Música Selecionada */}
        <div className="my-auto flex flex-col items-start justify-between gap-6 px-2 md:flex-row md:items-end">
          <div className="max-w-2xl space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              {selectedSong.secret && (
                <span className="rounded-full border border-white/60 bg-gradient-to-r from-[#FFD426] to-[#FF2E88] px-3 py-0.5 text-[11px] font-black uppercase tracking-wider text-[#090B1A] shadow-[0_0_20px_rgba(255,212,38,0.65)]">
                  SECRET • BOSTOLOGIA
                </span>
              )}
              {selectedSong.year && (
                <span className="font-mono-num rounded-full bg-white px-3 py-0.5 text-[11px] font-black text-[#090B1A] shadow">
                  {selectedSong.edition ?? `JUST DANCE ${selectedSong.year}`}
                </span>
              )}
              <span className="inline-flex items-center gap-1 rounded-full border border-white/25 bg-white/15 px-3 py-0.5 text-[11px] font-extrabold text-white backdrop-blur-md">
                <Users className="h-3 w-3 text-[#00E5FF]" />
                {coachLabel} · {selectedSong.coachCount} COACH
                {selectedSong.coachCount > 1 ? "ES" : ""}
              </span>
              {sweatMode && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#A3FF12] px-3 py-0.5 text-[11px] font-black text-[#090B1A]">
                  <Flame className="h-3 w-3" />~{estimatedKcal} KCAL
                </span>
              )}
            </div>

            <h1 className="font-display text-4xl font-black italic leading-[0.98] tracking-tight text-white drop-shadow-[0_6px_28px_rgba(0,0,0,0.65)] sm:text-6xl">
              {selectedSong.title.toUpperCase()}
            </h1>

            <p className="text-base font-bold text-white/85 sm:text-xl">
              {selectedSong.artist} ·{" "}
              <span className="font-mono-num text-[#00E5FF]">
                {selectedSong.bpm} BPM
              </span>
            </p>

            <div className="flex flex-wrap items-center gap-4 pt-1">
              <div className="flex items-center gap-2 rounded-full border border-white/20 bg-black/40 px-3.5 py-1.5 backdrop-blur">
                <span className="text-xs font-extrabold uppercase text-white/80">
                  {selectedSong.difficulty}
                </span>
                <DifficultyBars level={diffLevel} />
              </div>

              {topRec && (
                <div className="flex items-center gap-1.5 rounded-full bg-[#FFD426] px-3.5 py-1.5 text-xs font-black text-[#090B1A] shadow-lg">
                  <Trophy className="h-3.5 w-3.5" />
                  {topRec.is_megastar ? "MEGASTAR" : "RECORDE"}:{" "}
                  <span className="font-mono-num">
                    {topRec.score.toLocaleString("pt-BR")}
                  </span>
                </div>
              )}

              <button
                type="button"
                onClick={() => setPreviewMuted((m) => !m)}
                className="flex items-center gap-1.5 rounded-full border border-white/20 bg-black/40 px-3 py-1.5 text-xs font-bold text-white backdrop-blur hover:border-white/50"
              >
                {previewMuted ? (
                  <>
                    <VolumeX className="h-3.5 w-3.5 text-[#FF2E88]" />
                    Preview Mudo
                  </>
                ) : (
                  <>
                    <Volume2 className="h-3.5 w-3.5 text-[#00E5FF]" />
                    Preview Som
                  </>
                )}
              </button>

              {onOpenReplaceVideo && !selectedSong.videoUrl.startsWith("blob:") && (
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.unlock();
                    soundEngine.playMenuNavigate();
                    onOpenReplaceVideo(selectedSong);
                  }}
                  className="flex items-center gap-1.5 rounded-full border border-white/20 bg-black/40 px-3 py-1.5 text-xs font-bold text-white/85 backdrop-blur hover:border-[#FFD426] hover:text-[#FFD426]"
                  title="Substituir o vídeo desta música colando um link do YouTube"
                >
                  <Video className="h-3.5 w-3.5 text-[#FFD426]" />
                  Trocar Vídeo
                </button>
              )}
            </div>
          </div>

          {/* Botão icônico inclinado "DANCE" */}
          <div className="flex items-center gap-3 self-start md:self-end">
            <button
              type="button"
              onClick={() => {
                soundEngine.unlock();
                soundEngine.playMenuConfirm();
                onDanceNow(selectedSong);
              }}
              className="group relative -skew-x-12 rounded-2xl border-2 border-white/80 px-14 py-4 font-display text-3xl font-black italic tracking-wider text-white shadow-[0_18px_50px_rgba(255,46,136,0.55)] transition-transform duration-150 hover:scale-105 active:scale-95"
              style={{
                background: `linear-gradient(95deg, ${selectedSong.accentColor}, ${
                  selectedSong.secondaryColor ?? "#FF7A00"
                })`,
              }}
            >
              <span className="block skew-x-12 drop-shadow">DANCE</span>
            </button>
          </div>
        </div>

        {/* CARROSSEL INFERIOR + BUSCA + PLAYLIST CHIPS */}
        <div className="space-y-3 pb-1">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            {/* Chips de Playlist */}
            <div className="flex flex-wrap items-center gap-1.5">
              {hasBostologiaUnlocked && (
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.unlock();
                    soundEngine.playMenuNavigate();
                    onChangePlaylistFilter("secret-bostologia");
                  }}
                  className={`flex items-center gap-1 rounded-full px-3.5 py-1 text-xs font-black uppercase tracking-wide transition ${
                    playlistFilter === "secret-bostologia"
                      ? "border border-white bg-gradient-to-r from-[#FFD426] via-[#FF2E88] to-[#A855F7] text-white shadow-[0_0_24px_rgba(255,212,38,0.75)]"
                      : "border border-[#FFD426]/60 bg-[#FFD426]/20 text-[#FFD426] backdrop-blur hover:bg-[#FFD426]/30"
                  }`}
                >
                  <Sparkles className="h-3 w-3" />
                  PACK BOSTOLOGIA (
                  {
                    visiblePool.filter(
                      (s) => (s.secretCode ?? "").toLowerCase() === "bostologia"
                    ).length
                  }
                  )
                </button>
              )}
              {(
                [
                  { id: "all", label: `Todas (${visiblePool.length})` },
                  { id: "classics", label: "Clássicos" },
                  { id: "party", label: "Pop & Festa" },
                  { id: "sweat", label: "Sweat Intenso" },
                  { id: "groups", label: "Duetos & Grupos" },
                ] as const
              ).map((chip) => {
                const active = playlistFilter === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => {
                      soundEngine.unlock();
                      soundEngine.playMenuNavigate();
                      onChangePlaylistFilter(chip.id);
                    }}
                    className={`rounded-full px-3.5 py-1 text-xs font-extrabold transition ${
                      active
                        ? "bg-white text-[#090B1A] shadow"
                        : "border border-white/20 bg-black/40 text-white/80 backdrop-blur hover:border-white/50"
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>

            {/* Busca rápida + Baixar Música */}
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/50" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar música ou artista..."
                  className="w-48 rounded-full border border-white/20 bg-black/45 py-1.5 pl-8 pr-3 text-xs font-semibold text-white placeholder-white/45 backdrop-blur outline-none focus:border-[#00E5FF] sm:w-56"
                />
              </div>

              {onOpenDownloader && (
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.unlock();
                    soundEngine.playMenuNavigate();
                    onOpenDownloader();
                  }}
                  className="flex items-center gap-1 rounded-full border border-[#00E5FF]/60 bg-[#00E5FF]/20 px-3.5 py-1.5 text-xs font-extrabold text-[#00E5FF] backdrop-blur transition hover:bg-[#00E5FF]/30"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Baixar Música
                </button>
              )}
            </div>
          </div>

          {/* Tira Horizontal do Carrossel */}
          <div className="relative flex items-center gap-2">
            <button
              type="button"
              onClick={() => stepSong(-1)}
              aria-label="Anterior"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/25 bg-black/55 text-white backdrop-blur hover:border-white"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>

            <div
              ref={stripRef}
              className="flex flex-1 gap-3 overflow-x-auto px-1 py-2 scroll-smooth"
            >
              {activeList.map((song) => {
                const isSelected = song.id === selectedSong.id;
                return (
                  <button
                    key={song.id}
                    data-song-id={song.id}
                    type="button"
                    onClick={() => {
                      soundEngine.unlock();
                      if (isSelected) {
                        soundEngine.playMenuConfirm();
                        onDanceNow(song);
                      } else {
                        soundEngine.playMenuNavigate();
                        onSelectSong(song);
                      }
                    }}
                    className={`group relative flex w-44 shrink-0 flex-col overflow-hidden rounded-2xl border-2 text-left transition-all duration-200 sm:w-48 ${
                      isSelected
                        ? "-translate-y-1.5 scale-105 border-white shadow-[0_14px_32px_rgba(0,229,255,0.45)]"
                        : "border-white/15 bg-black/50 opacity-75 hover:opacity-100"
                    }`}
                  >
                    <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#12162E]">
                      {song.coverUrl ? (
                        <img
                          src={song.coverUrl}
                          alt={song.title}
                          loading="lazy"
                          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                        />
                      ) : (
                        <div
                          className="flex h-full w-full items-center justify-center font-display text-xs font-black text-white"
                          style={{ backgroundColor: song.accentColor }}
                        >
                          {song.title.slice(0, 12)}
                        </div>
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent" />
                      {song.secret && (
                        <span className="absolute left-2 top-2 rounded-full bg-gradient-to-r from-[#FFD426] to-[#FF2E88] px-2 py-0.5 text-[8px] font-black uppercase text-[#090B1A] shadow">
                          SECRET • BOSTOLOGIA
                        </span>
                      )}
                      <span className="absolute right-2 top-2 rounded-full bg-black/65 px-2 py-0.5 text-[9px] font-black text-white">
                        {song.coachCount}P
                      </span>
                    </div>

                    <div className="bg-[#0B0E20]/95 px-2.5 py-2">
                      <p className="font-display truncate text-xs font-black text-white">
                        {song.title}
                      </p>
                      <p className="truncate text-[10px] font-semibold text-white/60">
                        {song.artist}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => stepSong(1)}
              aria-label="Próxima"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/25 bg-black/55 text-white backdrop-blur hover:border-white"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
