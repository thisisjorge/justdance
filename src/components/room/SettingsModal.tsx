"use client";

import { useRef, useState } from "react";
import {
  Sliders,
  Volume2,
  Flame,
  RefreshCw,
  FolderOpen,
  Upload,
  X,
  ChevronDown,
  ChevronUp,
  User,
  Activity,
  Clock,
  Layers,
  Video,
} from "lucide-react";
import { soundEngine, type AudioVolumes } from "@/lib/audio/sfx";

interface SettingsModalProps {
  volumes: AudioVolumes;
  sweatMode: boolean;
  showSyncDebug: boolean;
  showExtraOverlays: boolean;
  syncOffsetMs: number;
  selectedSongTitle?: string | null;
  nickname: string;
  onUpdateVolumes: (patch: Partial<AudioVolumes>) => void;
  onToggleSweatMode: () => void;
  onToggleSyncDebug: () => void;
  onToggleExtraOverlays: () => void;
  onChangeSyncOffsetMs: (ms: number) => void;
  onOpenReplaceVideo?: () => void;
  onUpdateNickname: (name: string) => void;
  onRescanSongs: () => void;
  onPickLocalVideo: (file: File) => void;
  onOpenCustomJson: () => void;
  onClose: () => void;
}

export function SettingsModal({
  volumes,
  sweatMode,
  showSyncDebug,
  showExtraOverlays,
  syncOffsetMs,
  selectedSongTitle,
  nickname,
  onUpdateVolumes,
  onToggleSweatMode,
  onToggleSyncDebug,
  onToggleExtraOverlays,
  onChangeSyncOffsetMs,
  onOpenReplaceVideo,
  onUpdateNickname,
  onRescanSongs,
  onPickLocalVideo,
  onOpenCustomJson,
  onClose,
}: SettingsModalProps) {
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [nickDraft, setNickDraft] = useState(nickname);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const handleSaveNick = () => {
    const clean = nickDraft.trim();
    if (clean) {
      onUpdateNickname(clean);
      soundEngine.playMenuConfirm();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#090B1A]/75 p-4 backdrop-blur-xl">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-[28px] border border-white/20 bg-[#12162E]/95 p-6 text-white shadow-[0_32px_100px_rgba(0,0,0,0.65)]">
        <div className="mb-5 flex items-center justify-between border-b border-white/10 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-[#00E5FF] to-[#7A2BFF] text-white">
              <Sliders className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-xl font-black italic">
                CONFIGURAÇÕES
              </h2>
              <p className="text-xs text-white/60">
                Áudio, Modo Sweat, Dancer Card e Biblioteca
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              soundEngine.playMenuBack();
              onClose();
            }}
            className="rounded-full p-2 text-white/60 hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-5">
          {/* Sliders independentes de Volume */}
          <div className="space-y-3 rounded-2xl border border-white/10 bg-white/5 p-4">
            <h3 className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-[#00E5FF]">
              <Volume2 className="h-4 w-4" />
              Mixer de Áudio
            </h3>

            {(
              [
                { key: "music", label: "Música & Previews", color: "#00E5FF" },
                {
                  key: "sfx",
                  label: "Efeitos Sonoros (Menu & Acertos)",
                  color: "#FF2E88",
                },
                {
                  key: "crowd",
                  label: "Plateia & Reações",
                  color: "#A3FF12",
                },
              ] as const
            ).map((item) => {
              const val = Math.round(volumes[item.key] * 100);
              return (
                <div key={item.key} className="space-y-1">
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span className="text-white/90">{item.label}</span>
                    <span
                      className="font-mono-num font-bold"
                      style={{ color: item.color }}
                    >
                      {val}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={val}
                    onChange={(e) =>
                      onUpdateVolumes({
                        [item.key]: Number(e.target.value) / 100,
                      })
                    }
                    className="h-2 w-full cursor-pointer accent-[#00E5FF]"
                  />
                </div>
              );
            })}
          </div>

          {/* Modo Sweat & Dancer Card */}
          <div className="grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => {
                soundEngine.playMenuNavigate();
                onToggleSweatMode();
              }}
              className={`flex items-center justify-between rounded-2xl border p-3.5 text-left transition ${
                sweatMode
                  ? "border-[#A3FF12] bg-[#A3FF12]/15"
                  : "border-white/10 bg-white/5 hover:border-white/25"
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Flame
                  className={`h-5 w-5 ${
                    sweatMode ? "text-[#A3FF12]" : "text-white/50"
                  }`}
                />
                <div>
                  <p className="font-display text-xs font-black uppercase">
                    Modo Sweat
                  </p>
                  <p className="text-[11px] text-white/60">
                    Contador de Kcal ao vivo
                  </p>
                </div>
              </div>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
                  sweatMode
                    ? "bg-[#A3FF12] text-[#090B1A]"
                    : "bg-white/10 text-white/60"
                }`}
              >
                {sweatMode ? "ON" : "OFF"}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                soundEngine.playMenuNavigate();
                onToggleSyncDebug();
              }}
              className={`flex items-center justify-between rounded-2xl border p-3.5 text-left transition ${
                showSyncDebug
                  ? "border-[#00E5FF] bg-[#00E5FF]/15"
                  : "border-white/10 bg-white/5 hover:border-white/25"
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Activity
                  className={`h-5 w-5 ${
                    showSyncDebug ? "text-[#00E5FF]" : "text-white/50"
                  }`}
                />
                <div>
                  <p className="font-display text-xs font-black uppercase">
                    Mostrar % de Sincronia (Debug)
                  </p>
                  <p className="text-[11px] text-white/60">
                    Precisão em tempo real na webcam
                  </p>
                </div>
              </div>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
                  showSyncDebug
                    ? "bg-[#00E5FF] text-[#090B1A]"
                    : "bg-white/10 text-white/60"
                }`}
              >
                {showSyncDebug ? "ON" : "OFF"}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                soundEngine.playMenuNavigate();
                onToggleExtraOverlays();
              }}
              className={`flex items-center justify-between rounded-2xl border p-3.5 text-left transition sm:col-span-2 ${
                showExtraOverlays
                  ? "border-[#FFD426] bg-[#FFD426]/15"
                  : "border-white/10 bg-white/5 hover:border-white/25"
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Layers
                  className={`h-5 w-5 ${
                    showExtraOverlays ? "text-[#FFD426]" : "text-white/50"
                  }`}
                />
                <div>
                  <p className="font-display text-xs font-black uppercase">
                    Pictogramas / Karaokê Extras no Palco
                  </p>
                  <p className="text-[11px] text-white/60">
                    Desligado por padrão em vídeos de gameplay que já exibem a HUD oficial
                  </p>
                </div>
              </div>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
                  showExtraOverlays
                    ? "bg-[#FFD426] text-[#090B1A]"
                    : "bg-white/10 text-white/60"
                }`}
              >
                {showExtraOverlays ? "ON" : "OFF"}
              </span>
            </button>

            {/* Slider Ajuste de Sincronia (-400ms a +400ms) */}
            <div className="space-y-2 rounded-2xl border border-white/10 bg-white/5 p-3.5 sm:col-span-2">
              <div className="flex items-center justify-between text-xs font-bold">
                <span className="flex items-center gap-1.5 text-white/90">
                  <Clock className="h-4 w-4 text-[#00E5FF]" />
                  Ajuste de Sincronia (ms)
                </span>
                <span className="font-mono-num font-black text-[#00E5FF]">
                  {syncOffsetMs > 0 ? `+${syncOffsetMs}ms` : `${syncOffsetMs}ms`}
                </span>
              </div>
              <input
                type="range"
                min={-400}
                max={400}
                step={25}
                value={syncOffsetMs}
                onChange={(e) => onChangeSyncOffsetMs(Number(e.target.value))}
                className="h-2 w-full cursor-pointer accent-[#00E5FF]"
              />
              <div className="flex items-center justify-between text-[10px] text-white/50">
                <span>-400ms (mais cedo)</span>
                <button
                  type="button"
                  onClick={() => onChangeSyncOffsetMs(0)}
                  className="text-white/70 underline hover:text-white"
                >
                  Zerar (0ms)
                </button>
                <span>+400ms (mais tarde)</span>
              </div>
            </div>

            {onOpenReplaceVideo && selectedSongTitle && (
              <button
                type="button"
                onClick={() => {
                  soundEngine.playMenuNavigate();
                  onClose();
                  onOpenReplaceVideo();
                }}
                className="flex items-center justify-between rounded-2xl border border-[#FFD426]/40 bg-[#FFD426]/10 p-3.5 text-left transition hover:border-[#FFD426] sm:col-span-2"
              >
                <div className="flex items-center gap-2.5">
                  <Video className="h-5 w-5 text-[#FFD426]" />
                  <div>
                    <p className="font-display text-xs font-black uppercase text-[#FFD426]">
                      Trocar Vídeo (Colar URL do YouTube)
                    </p>
                    <p className="text-[11px] text-white/70">
                      Substituir vídeo de &ldquo;{selectedSongTitle}&rdquo; em 1080p/720p
                    </p>
                  </div>
                </div>
                <span className="rounded-full bg-[#FFD426] px-2.5 py-0.5 text-[10px] font-black text-[#090B1A]">
                  ABRIR
                </span>
              </button>
            )}

            <div className="rounded-2xl border border-white/10 bg-white/5 p-3 sm:col-span-2">
              <label className="mb-1 flex items-center gap-1.5 text-[11px] font-bold text-white/70">
                <User className="h-3.5 w-3.5 text-[#FF2E88]" />
                Dancer Card (Apelido)
              </label>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  maxLength={18}
                  value={nickDraft}
                  onChange={(e) => setNickDraft(e.target.value)}
                  className="min-w-0 flex-1 rounded-xl border border-white/15 bg-black/40 px-2.5 py-1.5 text-xs font-semibold text-white outline-none focus:border-[#00E5FF]"
                />
                <button
                  type="button"
                  onClick={handleSaveNick}
                  className="rounded-xl bg-[#FF2E88] px-3 py-1.5 text-[11px] font-bold text-white"
                >
                  Salvar
                </button>
              </div>
            </div>
          </div>

          {/* Avançado (escondido discretamente dentro da Engrenagem) */}
          <div className="rounded-2xl border border-white/10 bg-white/5">
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="flex w-full items-center justify-between px-4 py-3 text-xs font-bold text-white/80 hover:text-white"
            >
              <span>Biblioteca Local & Ferramentas Avançadas</span>
              {showAdvanced ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
            </button>

            {showAdvanced && (
              <div className="flex flex-wrap gap-2 border-t border-white/10 p-4">
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playMenuNavigate();
                    onRescanSongs();
                  }}
                  className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs font-bold text-white hover:border-[#00E5FF]"
                >
                  <RefreshCw className="h-3.5 w-3.5 text-[#00E5FF]" />
                  Reescanear `public/songs/`
                </button>

                <input
                  ref={fileRef}
                  type="file"
                  accept="video/mp4,video/webm,.mp4,.webm"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      onPickLocalVideo(file);
                      onClose();
                    }
                    e.target.value = "";
                  }}
                />
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs font-bold text-white hover:border-[#A3FF12]"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-[#A3FF12]" />
                  Abrir MP4/WebM do PC
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenCustomJson();
                  }}
                  className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs font-bold text-white hover:border-[#FF2E88]"
                >
                  <Upload className="h-3.5 w-3.5 text-[#FF2E88]" />
                  Importar JSON UbiArt
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
