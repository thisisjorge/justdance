"use client";

import { useState } from "react";
import { Download, Loader2, Sparkles, X } from "lucide-react";
import { soundEngine } from "@/lib/audio/sfx";

interface SongDownloaderModalProps {
  onSuccess: (slug: string) => void;
  onClose: () => void;
}

export function SongDownloaderModal({
  onSuccess,
  onClose,
}: SongDownloaderModalProps) {
  const [query, setQuery] = useState("");
  const [artist, setArtist] = useState("");
  const [bpm, setBpm] = useState(124);
  const [coaches, setCoaches] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleDownload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) {
      setError("Digite o nome da música (ex.: Shakira Try Everything).");
      return;
    }

    setError(null);
    setLoading(true);
    soundEngine.unlock();
    soundEngine.playMenuConfirm();

    try {
      const res = await fetch("/api/songs/download", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: query.trim(),
          title: query.trim(),
          artist: artist.trim() || "Just Dance+",
          bpm,
          coaches,
          difficulty: 2,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        slug?: string;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.slug) {
        throw new Error(data.error || "Erro ao baixar música.");
      }

      soundEngine.playPlayerJoin();
      onSuccess(data.slug);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Falha ao baixar coreografia."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#090B1A]/75 p-4 backdrop-blur-xl">
      <form
        onSubmit={handleDownload}
        className="w-full max-w-md space-y-4 rounded-[28px] border border-white/20 bg-[#12162E]/95 p-6 text-white shadow-[0_32px_100px_rgba(0,0,0,0.7)]"
      >
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-[#FF2E88] to-[#FF7A00]">
              <Sparkles className="h-5 w-5 text-white" />
            </div>
            <div>
              <h2 className="font-display text-lg font-black italic">
                JUST DANCE+ DOWNLOADER
              </h2>
              <p className="text-[11px] text-white/60">
                Baixe qualquer coreografia oficial direto para o carrossel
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
            className="rounded-full p-1.5 text-white/60 hover:bg-white/10 hover:text-white disabled:opacity-40"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-bold text-white/80">
              Nome da Música (ou busca completa)
            </label>
            <input
              type="text"
              required
              disabled={loading}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ex.: Bruno Mars 24K Magic"
              className="w-full rounded-xl border border-white/15 bg-black/40 px-3.5 py-2.5 text-sm font-semibold text-white placeholder-white/35 outline-none focus:border-[#00E5FF]"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-white/80">
              Artista (opcional)
            </label>
            <input
              type="text"
              disabled={loading}
              value={artist}
              onChange={(e) => setArtist(e.target.value)}
              placeholder="Ex.: Bruno Mars"
              className="w-full rounded-xl border border-white/15 bg-black/40 px-3.5 py-2 text-xs font-semibold text-white placeholder-white/35 outline-none focus:border-[#00E5FF]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-bold text-white/80">
                BPM Estimado
              </label>
              <input
                type="number"
                min={70}
                max={185}
                disabled={loading}
                value={bpm}
                onChange={(e) => setBpm(Number(e.target.value) || 124)}
                className="font-mono-num w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-xs font-bold text-white outline-none focus:border-[#00E5FF]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-white/80">
                Coaches (1–4)
              </label>
              <select
                disabled={loading}
                value={coaches}
                onChange={(e) => setCoaches(Number(e.target.value))}
                className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-xs font-bold text-white outline-none focus:border-[#00E5FF]"
              >
                <option value={1}>1 (Solo)</option>
                <option value={2}>2 (Dueto)</option>
                <option value={3}>3 (Trio)</option>
                <option value={4}>4 (Quarteto)</option>
              </select>
            </div>
          </div>
        </div>

        {error && (
          <p className="rounded-xl border border-red-400/30 bg-red-500/15 px-3 py-2 text-xs font-semibold text-red-200">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={loading}
          className="flex w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#FF2E88] to-[#FF7A00] px-6 py-3.5 font-display text-sm font-black uppercase tracking-wide text-white shadow-lg transition hover:scale-[1.01] disabled:opacity-60"
        >
          {loading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Baixando & Gerando Timeline...
            </>
          ) : (
            <>
              <Download className="h-4 w-4" />
              Baixar e Adicionar ao Carrossel
            </>
          )}
        </button>
      </form>
    </div>
  );
}
