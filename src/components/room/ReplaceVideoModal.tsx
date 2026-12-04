"use client";

import { useState } from "react";
import { Loader2, Video, X, CheckCircle2, AlertCircle } from "lucide-react";
import type { UbiArtSong } from "@/lib/dance-engine/types";
import { soundEngine } from "@/lib/audio/sfx";

interface ReplaceVideoModalProps {
  song: UbiArtSong;
  onSuccess: (slug: string) => void;
  onClose: () => void;
}

export function ReplaceVideoModal({
  song,
  onSuccess,
  onClose,
}: ReplaceVideoModalProps) {
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUrl = url.trim();
    if (!cleanUrl) return;

    setLoading(true);
    setError(null);
    setSuccessMsg(null);
    soundEngine.unlock();
    soundEngine.playMenuConfirm();

    try {
      const res = await fetch("/api/songs/replace-video", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slug: song.folderName || song.id,
          url: cleanUrl,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        slug?: string;
        resolution?: string;
        windows?: number;
        secretAudioPreserved?: boolean;
        error?: string;
      };

      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Falha ao substituir vídeo.");
      }

      setSuccessMsg(
        `Vídeo atualizado (${data.resolution ?? "HD"}, ${data.windows ?? 0} janelas de pose${
          data.secretAudioPreserved ? ", áudio SoundCloud preservado" : ""
        })!`
      );
      window.setTimeout(() => {
        onSuccess(data.slug ?? song.id);
      }, 900);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Erro ao processar vídeo."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#090B1A]/80 p-4 backdrop-blur-xl">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-lg space-y-4 rounded-[28px] border border-white/20 bg-[#12162E]/95 p-6 text-white shadow-[0_32px_100px_rgba(0,0,0,0.65)]"
      >
        <div className="flex items-center justify-between border-b border-white/10 pb-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-[#FFD426] to-[#FF2E88] text-[#090B1A]">
              <Video className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-lg font-black italic">
                TROCAR VÍDEO (URL DO YOUTUBE)
              </h2>
              <p className="text-xs text-white/65">
                {song.title} · {song.artist}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => {
              soundEngine.playMenuBack();
              onClose();
            }}
            className="rounded-full p-2 text-white/60 hover:bg-white/10 hover:text-white disabled:opacity-40"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-2">
          <label className="block text-xs font-bold text-white/80">
            Cole o link exato do YouTube (gameplay limpa 1080p/720p):
          </label>
          <input
            type="url"
            required
            disabled={loading}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://www.youtube.com/watch?v=..."
            className="w-full rounded-2xl border border-white/15 bg-black/45 px-4 py-3 text-sm text-white placeholder-white/35 outline-none focus:border-[#FFD426]"
          />
          <p className="text-[11px] text-white/55">
            {song.secret
              ? "Faixa secreta detectada: o áudio exclusivo do SoundCloud será preservado 100% intacto sobre o novo vídeo e o pose_track.json será regenerado."
              : "O vídeo será baixado em 1080p/720p, limpo com Auto-Trim conservador, com nova capa e pose_track.json regenerado automaticamente."}
          </p>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-2xl border border-red-500/40 bg-red-950/60 p-3 text-xs text-red-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
            <span>{error}</span>
          </div>
        )}

        {successMsg && (
          <div className="flex items-center gap-2 rounded-2xl border border-[#22FF66]/40 bg-[#22FF66]/15 p-3 text-xs font-bold text-[#22FF66]">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => {
              soundEngine.playMenuBack();
              onClose();
            }}
            className="rounded-full border border-white/20 px-4 py-2 text-xs font-bold text-white/75 hover:border-white/45 disabled:opacity-40"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={loading || !url.trim()}
            className="flex items-center gap-2 rounded-full bg-gradient-to-r from-[#FFD426] to-[#FF2E88] px-6 py-2.5 font-display text-xs font-black uppercase text-[#090B1A] shadow-lg transition hover:brightness-110 disabled:opacity-50"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Baixando e extraindo poses...
              </>
            ) : (
              "Substituir Vídeo"
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
