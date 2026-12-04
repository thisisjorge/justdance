"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import {
  Camera,
  Smartphone,
  Eye,
  Check,
  Copy,
  Sparkles,
  ArrowRight,
} from "lucide-react";
import type { PlayerRole } from "@/lib/dance-engine/types";
import { soundEngine } from "@/lib/audio/sfx";

interface RolePickerModalProps {
  roomCode: string;
  playerId: string;
  initialNickname?: string;
  mobilePaired?: boolean;
  onConfirm: (nickname: string, role: PlayerRole) => void;
}

export function RolePickerModal({
  roomCode,
  playerId,
  initialNickname = "",
  mobilePaired = false,
  onConfirm,
}: RolePickerModalProps) {
  const [nickname, setNickname] = useState(initialNickname);
  const [selectedRole, setSelectedRole] = useState<PlayerRole>("webcam");
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [pairUrl, setPairUrl] = useState<string>("");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const cleanName = nickname.trim() || "Dançarino";
    const url = `${window.location.origin}/play/${encodeURIComponent(
      roomCode.toUpperCase()
    )}?playerId=${encodeURIComponent(playerId)}&name=${encodeURIComponent(
      cleanName
    )}`;
    setPairUrl(url);

    QRCode.toDataURL(url, {
      width: 200,
      margin: 1,
      color: { dark: "#10142A", light: "#FFFFFF" },
    })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(null));
  }, [roomCode, playerId, nickname]);

  const handleCopy = async () => {
    if (!pairUrl) return;
    try {
      await navigator.clipboard.writeText(pairUrl);
      soundEngine.unlock();
      soundEngine.playPlayerJoin();
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = nickname.trim() || "Dançarino";
    if (!clean) {
      setError("Escolha um apelido para aparecer na sala.");
      return;
    }
    soundEngine.unlock();
    soundEngine.playPlayerJoin();
    onConfirm(clean, selectedRole);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#080B1C]/85 p-4 backdrop-blur-xl">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-2xl rounded-[32px] border border-white/20 bg-[#12162E]/95 p-6 text-white shadow-[0_32px_90px_rgba(0,0,0,0.75)] sm:p-8"
      >
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-[#FF2E88] to-[#FF7A00] text-white shadow">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <h1 className="font-display text-2xl font-black italic text-white">
              ESCOLHA SEU CONTROLE · SALA{" "}
              <span className="font-mono-num text-[#00E5FF]">
                {roomCode.toUpperCase()}
              </span>
            </h1>
            <p className="text-xs font-medium text-white/65">
              Entre com Webcam, Celular ou Espectador (suporte a 6+ jogadores)
            </p>
          </div>
        </div>

        <div className="mb-5">
          <label
            htmlFor="room-nickname"
            className="mb-1.5 block text-xs font-bold text-white/75"
          >
            Seu Dancer Card (Apelido)
          </label>
          <input
            id="room-nickname"
            type="text"
            maxLength={18}
            autoFocus
            value={nickname}
            onChange={(e) => {
              setError(null);
              setNickname(e.target.value);
            }}
            placeholder="Ex.: NeonStar"
            className="w-full rounded-2xl border border-white/15 bg-black/40 px-4 py-3 text-sm font-semibold text-white placeholder-white/35 outline-none transition focus:border-[#00E5FF]"
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <button
            type="button"
            onClick={() => {
              soundEngine.unlock();
              soundEngine.playMenuNavigate();
              setSelectedRole("webcam");
            }}
            className={`flex flex-col items-start rounded-2xl border-2 p-4 text-left transition ${
              selectedRole === "webcam"
                ? "border-[#FF2E88] bg-[#FF2E88]/15 shadow-md"
                : "border-white/15 bg-white/5 hover:border-white/35"
            }`}
          >
            <Camera
              className={`mb-2.5 h-6 w-6 ${
                selectedRole === "webcam" ? "text-[#FF2E88]" : "text-white/60"
              }`}
            />
            <span className="font-display text-sm font-extrabold text-white">
              Dançar com Webcam
            </span>
            <span className="mt-1 text-xs leading-relaxed text-white/65">
              Pontuação automática via MediaPipe Pose e vídeo ao vivo.
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              soundEngine.unlock();
              soundEngine.playMenuNavigate();
              setSelectedRole("mobile");
            }}
            className={`flex flex-col items-start rounded-2xl border-2 p-4 text-left transition ${
              selectedRole === "mobile"
                ? "border-[#00E5FF] bg-[#00E5FF]/15 shadow-md"
                : "border-white/15 bg-white/5 hover:border-white/35"
            }`}
          >
            <Smartphone
              className={`mb-2.5 h-6 w-6 ${
                selectedRole === "mobile" ? "text-[#00E5FF]" : "text-white/60"
              }`}
            />
            <span className="font-display text-sm font-extrabold text-white">
              Dançar com Celular
            </span>
            <span className="mt-1 text-xs leading-relaxed text-white/65">
              Pareie pelo QR Code sem instalar nenhum app.
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              soundEngine.unlock();
              soundEngine.playMenuNavigate();
              setSelectedRole("spectator");
            }}
            className={`flex flex-col items-start rounded-2xl border-2 p-4 text-left transition ${
              selectedRole === "spectator"
                ? "border-[#A3FF12] bg-[#A3FF12]/15 shadow-md"
                : "border-white/15 bg-white/5 hover:border-white/35"
            }`}
          >
            <Eye
              className={`mb-2.5 h-6 w-6 ${
                selectedRole === "spectator"
                  ? "text-[#A3FF12]"
                  : "text-white/60"
              }`}
            />
            <span className="font-display text-sm font-extrabold text-white">
              Apenas Assistir
            </span>
            <span className="mt-1 text-xs leading-relaxed text-white/65">
              Acompanhe os amigos, reaja e comente no chat.
            </span>
          </button>
        </div>

        {selectedRole === "mobile" && (
          <div className="mt-4 flex flex-col items-center gap-4 rounded-2xl border border-[#00E5FF]/40 bg-[#00E5FF]/10 p-4 sm:flex-row">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt="QR Code para parear celular"
                className="h-28 w-28 shrink-0 rounded-xl bg-white p-1.5 shadow"
              />
            ) : (
              <div className="h-28 w-28 shrink-0 animate-pulse rounded-xl bg-white/10" />
            )}

            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex items-center gap-2">
                <span className="font-display text-sm font-extrabold text-white">
                  Escaneie com a câmera do celular
                </span>
                {mobilePaired && (
                  <span className="rounded-full bg-[#22FF66]/20 px-2 py-0.5 text-[11px] font-bold text-[#22FF66]">
                    Pareado!
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <code className="font-mono-num block min-w-0 flex-1 truncate rounded-xl border border-white/15 bg-black/50 px-3 py-1.5 text-[11px] font-bold text-[#00E5FF]">
                  {`/play/${roomCode.toUpperCase()}?playerId=${playerId}`}
                </code>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="flex shrink-0 items-center gap-1 rounded-xl border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-bold text-white hover:border-[#00E5FF]"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#A3FF12]" />
                      Copiado
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copiar
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}

        {error && (
          <p className="mt-4 rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-600">
            {error}
          </p>
        )}

        <div className="mt-6 flex justify-end">
          <button
            type="submit"
            className="flex items-center gap-2 rounded-full bg-gradient-to-r from-[#FF1E8A] to-[#FF7A00] px-7 py-3.5 font-display text-sm font-black text-white shadow-[0_12px_28px_rgba(255,30,138,0.35)] transition hover:scale-[1.02]"
          >
            Ir para Seleção de Músicas
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </form>
    </div>
  );
}
