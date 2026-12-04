"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import type { RealtimeChannel } from "@supabase/supabase-js";
import {
  Smartphone,
  ShieldCheck,
  Wifi,
  Zap,
  AlertTriangle,
  Sparkles,
  Lock,
} from "lucide-react";
import {
  ensureAnonymousAuth,
  getSupabaseClient,
  isSupabaseConfigured,
} from "@/lib/supabase/client";
import {
  OFFICIAL_RATING_STYLE,
  type RatingOrGold,
} from "@/lib/dance-engine/types";
import { soundEngine } from "@/lib/audio/sfx";

interface DeviceMotionEventConstructorWithPermission {
  requestPermission?: () => Promise<"granted" | "denied">;
}

interface WakeLockSentinelLike {
  released: boolean;
  release: () => Promise<void>;
  addEventListener?: (type: string, listener: () => void) => void;
}

const RATING_STYLES = OFFICIAL_RATING_STYLE;

export default function MobileControllerPage() {
  const params = useParams<{ code: string }>();
  const roomCode = (params?.code || "PARTY").toUpperCase();

  const [playerId, setPlayerId] = useState<string>("mobile-player");
  const [nickname, setNickname] = useState<string>("Celular");
  const [isSecure, setIsSecure] = useState<boolean>(true);
  const [permissionState, setPermissionState] = useState<
    "idle" | "granted" | "denied" | "unsupported"
  >("idle");
  const [wakeLockActive, setWakeLockActive] = useState<boolean>(false);
  const [rtStatus, setRtStatus] = useState<
    "connecting" | "connected" | "demo"
  >("connecting");
  const [accel, setAccel] = useState({ x: 0, y: 0, z: 0, mag: 0 });
  const [packetsSent, setPacketsSent] = useState(0);
  const [latestFeedback, setLatestFeedback] = useState<{
    rating: RatingOrGold;
    score: number;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const channelRef = useRef<RealtimeChannel | null>(null);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const latestVectorRef = useRef({ x: 0, y: 0, z: 0 });
  const gravityRef = useRef({ x: 0, y: 0, z: 0 });
  const seqRef = useRef(0);
  const isTrackingRef = useRef(false);

  // Lê playerId e nickname da query string no client sem depender de Suspense
  useEffect(() => {
    if (typeof window === "undefined") return;
    setIsSecure(window.isSecureContext);
    const sp = new URLSearchParams(window.location.search);
    const pid = sp.get("playerId");
    const nick = sp.get("name");
    if (pid) setPlayerId(pid);
    if (nick) setNickname(nick);
  }, []);

  // Conecta ao canal Supabase Realtime Broadcast da sala
  useEffect(() => {
    let cancelled = false;
    const supabase = getSupabaseClient();

    async function connectRealtime() {
      await ensureAnonymousAuth();
      if (cancelled) return;

      if (!supabase || !isSupabaseConfigured()) {
        setRtStatus("demo");
        return;
      }

      const channel = supabase.channel(`room:${roomCode}`, {
        config: {
          broadcast: { self: false },
        },
      });

      channel.on("broadcast", { event: "score_update" }, ({ payload }) => {
        const p = payload as {
          playerId?: string;
          score?: number;
          latestRating?: RatingOrGold;
        };
        if (p?.playerId === playerId && p.latestRating) {
          setLatestFeedback({
            rating: p.latestRating,
            score: p.score ?? 0,
          });
          soundEngine.playRatingFeedback(
            p.latestRating === "GOLD" ? "PERFECT" : p.latestRating,
            p.latestRating === "GOLD"
          );
          if (navigator.vibrate) {
            navigator.vibrate(p.latestRating === "GOLD" ? [50, 40, 80] : 25);
          }
        }
      });

      channel.subscribe((status) => {
        if (cancelled) return;
        if (status === "SUBSCRIBED") {
          setRtStatus("connected");
        }
      });

      channelRef.current = channel;
    }

    void connectRealtime();

    return () => {
      cancelled = true;
      if (channelRef.current && supabase) {
        void supabase.removeChannel(channelRef.current);
        channelRef.current = null;
      }
    };
  }, [roomCode, playerId]);

  // WakeLock API: impede o celular de apagar a tela durante a música
  const acquireWakeLock = useCallback(async () => {
    if (typeof navigator === "undefined" || !("wakeLock" in navigator)) {
      setWakeLockActive(false);
      return;
    }
    try {
      const navWithWakeLock = navigator as Navigator & {
        wakeLock: { request: (type: "screen") => Promise<WakeLockSentinelLike> };
      };
      const sentinel = await navWithWakeLock.wakeLock.request("screen");
      wakeLockRef.current = sentinel;
      setWakeLockActive(true);
      sentinel.addEventListener?.("release", () => {
        setWakeLockActive(false);
      });
    } catch {
      setWakeLockActive(false);
    }
  }, []);

  useEffect(() => {
    const handleVisibility = () => {
      if (
        document.visibilityState === "visible" &&
        permissionState === "granted"
      ) {
        void acquireWakeLock();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      void wakeLockRef.current?.release();
    };
  }, [acquireWakeLock, permissionState]);

  // Loop de transmissão a 30Hz (33.3ms) via Supabase Realtime Broadcast
  useEffect(() => {
    if (permissionState !== "granted") return;

    const interval = window.setInterval(() => {
      if (!isTrackingRef.current) return;
      const { x, y, z } = latestVectorRef.current;
      const mag = Math.sqrt(x * x + y * y + z * z);

      setAccel({
        x: Number(x.toFixed(2)),
        y: Number(y.toFixed(2)),
        z: Number(z.toFixed(2)),
        mag: Number(mag.toFixed(2)),
      });

      const payload = {
        playerId,
        x: Number(x.toFixed(3)),
        y: Number(y.toFixed(3)),
        z: Number(z.toFixed(3)),
        ts: Date.now(),
        seq: ++seqRef.current,
      };

      if (channelRef.current && rtStatus === "connected") {
        void channelRef.current.send({
          type: "broadcast",
          event: "mobile_motion",
          payload,
        });
      } else if (rtStatus === "demo" && payload.seq % 2 === 0) {
        // Relay HTTP local (~15Hz) para testar pareamento real via túnel HTTPS sem chaves Supabase
        void fetch("/api/demo-motion", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ roomCode, ...payload }),
        }).catch(() => undefined);
      }
      setPacketsSent((c) => c + 1);
    }, 33);

    return () => {
      window.clearInterval(interval);
    };
  }, [permissionState, playerId, rtStatus, roomCode]);

  // Listener de DeviceMotionEvent (com filtro passa-alta se gravity não vier separada)
  useEffect(() => {
    if (permissionState !== "granted") return;

    const handleMotion = (event: DeviceMotionEvent) => {
      const linear = event.acceleration;
      if (
        linear &&
        linear.x !== null &&
        linear.y !== null &&
        linear.z !== null
      ) {
        latestVectorRef.current = {
          x: linear.x,
          y: linear.y,
          z: linear.z,
        };
        return;
      }

      const withGrav = event.accelerationIncludingGravity;
      if (
        withGrav &&
        withGrav.x !== null &&
        withGrav.y !== null &&
        withGrav.z !== null
      ) {
        const alpha = 0.8;
        gravityRef.current.x =
          alpha * gravityRef.current.x + (1 - alpha) * withGrav.x;
        gravityRef.current.y =
          alpha * gravityRef.current.y + (1 - alpha) * withGrav.y;
        gravityRef.current.z =
          alpha * gravityRef.current.z + (1 - alpha) * withGrav.z;

        latestVectorRef.current = {
          x: withGrav.x - gravityRef.current.x,
          y: withGrav.y - gravityRef.current.y,
          z: withGrav.z - gravityRef.current.z,
        };
      }
    };

    isTrackingRef.current = true;
    window.addEventListener("devicemotion", handleMotion);
    return () => {
      isTrackingRef.current = false;
      window.removeEventListener("devicemotion", handleMotion);
    };
  }, [permissionState]);

  // Botão explícito exigido pelo iOS Safari 13+ e suporte automático no Android Chrome
  const handleActivateSensors = async () => {
    setErrorMsg(null);
    soundEngine.unlock();
    await acquireWakeLock();

    if (typeof window === "undefined" || !("DeviceMotionEvent" in window)) {
      setPermissionState("unsupported");
      setErrorMsg("Este navegador não expõe a API DeviceMotionEvent.");
      return;
    }

    const dm =
      DeviceMotionEvent as unknown as DeviceMotionEventConstructorWithPermission;

    try {
      if (typeof dm.requestPermission === "function") {
        // Deve ser chamado diretamente dentro do evento de clique no iOS Safari
        const result = await dm.requestPermission();
        if (result === "granted") {
          setPermissionState("granted");
          soundEngine.playPlayerJoin();
        } else {
          setPermissionState("denied");
          setErrorMsg(
            "Permissão de movimento negada no iOS. Reabra a aba e toque em Permitir."
          );
        }
      } else {
        // Android Chrome / Desktop browsers
        setPermissionState("granted");
        soundEngine.playPlayerJoin();
      }
    } catch (err) {
      setPermissionState("denied");
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Não foi possível solicitar permissão aos sensores."
      );
    }
  };

  // Botão útil para validar pareamento e pontuação mesmo em desktop sem acelerômetro
  const handleSimulateBurst = () => {
    soundEngine.unlock();
    soundEngine.playMenuNavigate();
    const burst = {
      playerId,
      x: Number(((Math.random() - 0.5) * 14).toFixed(3)),
      y: Number((7 + Math.random() * 8).toFixed(3)),
      z: Number(((Math.random() - 0.5) * 6).toFixed(3)),
      ts: Date.now(),
      seq: ++seqRef.current,
    };
    latestVectorRef.current = { x: burst.x, y: burst.y, z: burst.z };
    setAccel({
      x: burst.x,
      y: burst.y,
      z: burst.z,
      mag: Number(
        Math.sqrt(
          burst.x * burst.x + burst.y * burst.y + burst.z * burst.z
        ).toFixed(2)
      ),
    });
    if (channelRef.current && rtStatus === "connected") {
      void channelRef.current.send({
        type: "broadcast",
        event: "mobile_motion",
        payload: burst,
      });
    } else if (rtStatus === "demo") {
      void fetch("/api/demo-motion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roomCode, ...burst }),
      }).catch(() => undefined);
    }
    setPacketsSent((c) => c + 1);
  };

  const feedbackMeta = latestFeedback
    ? RATING_STYLES[latestFeedback.rating]
    : null;
  const ringScale = Math.min(1.45, 1 + accel.mag * 0.028);

  return (
    <main className="relative flex min-h-[100dvh] flex-col justify-between overflow-hidden bg-gradient-to-br from-[#FFFFFF] via-[#EAF6FF] to-[#FCEBFF] px-5 py-6 text-[#10142A]">
      {/* Topo */}
      <header className="flex items-center justify-between border-b border-[#DCE4F7] pb-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-[#FF1E8A] to-[#FF9500] text-white shadow">
            <Smartphone className="h-5 w-5" />
          </div>
          <div>
            <p className="font-display text-sm font-black">
              Controle · Sala{" "}
              <span className="font-mono-num text-[#0088CC]">{roomCode}</span>
            </p>
            <p className="text-xs font-semibold text-[#5E678C]">{nickname}</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold ${
              wakeLockActive
                ? "border-[#22C55E]/40 bg-[#F0FDF4] text-[#15803D]"
                : "border-[#DCE4F7] bg-white text-[#5E678C]"
            }`}
          >
            <Lock className="h-3 w-3" />
            {wakeLockActive ? "Tela Travada" : "WakeLock Off"}
          </span>

          <span
            className={`flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold ${
              rtStatus === "connected"
                ? "border-[#00C2FF]/40 bg-[#EFFAFF] text-[#0088CC]"
                : "border-[#FF9500]/40 bg-[#FFF7ED] text-[#C2410C]"
            }`}
          >
            <Wifi className="h-3 w-3" />
            {rtStatus === "connected"
              ? "30Hz Live"
              : rtStatus === "demo"
                ? "Demo Live"
                : "Conectando"}
          </span>
        </div>
      </header>

      {/* Aviso HTTPS caso aberto via HTTP na rede local */}
      {!isSecure && (
        <div className="my-3 flex items-start gap-2.5 rounded-2xl border border-[#FFD000] bg-[#FFFBEB] p-3 text-xs font-semibold text-[#92400E]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Sensores exigem HTTPS no iOS Safari e Android Chrome. Use o link
            HTTPS do túnel para testar no celular.
          </span>
        </div>
      )}

      {/* Área Central */}
      <section className="my-auto flex flex-col items-center justify-center py-6 text-center">
        {permissionState !== "granted" ? (
          <div className="w-full max-w-sm space-y-5 rounded-[28px] border-2 border-white bg-white/90 p-6 shadow-xl backdrop-blur">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-[#FFF0F7] text-[#FF1E8A]">
              <Zap className="h-8 w-8" />
            </div>

            <div className="space-y-2">
              <h1 className="font-display text-2xl font-black text-[#10142A]">
                Segure na mão direita
              </h1>
              <p className="text-sm leading-relaxed text-[#5E678C]">
                Toque abaixo para liberar o acelerômetro/giroscópio (iOS &
                Android) e manter sua tela sempre acesa.
              </p>
            </div>

            <button
              type="button"
              onClick={handleActivateSensors}
              className="flex w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#FF1E8A] to-[#FF7A00] px-5 py-4 font-display text-base font-black text-white shadow-[0_14px_30px_rgba(255,30,138,0.35)] transition active:scale-[0.98]"
            >
              <ShieldCheck className="h-5 w-5" />
              ATIVAR SENSORES & PAREAR
            </button>

            {errorMsg && (
              <p className="rounded-xl bg-red-50 p-3 text-xs font-semibold text-red-600">
                {errorMsg}
              </p>
            )}
          </div>
        ) : (
          <div className="flex w-full max-w-sm flex-col items-center space-y-6">
            {/* Anel reativo de energia */}
            <div className="relative flex h-52 w-52 items-center justify-center">
              <div
                className="absolute inset-0 rounded-full border-4 border-[#00C2FF]/50 transition-transform duration-75"
                style={{
                  transform: `scale(${ringScale})`,
                  boxShadow: `0 0 ${Math.min(48, 12 + accel.mag * 2)}px rgba(0, 194, 255, 0.45)`,
                }}
              />
              <div className="flex h-44 w-44 flex-col items-center justify-center rounded-full border-2 border-white bg-white shadow-xl">
                {feedbackMeta ? (
                  <>
                    <span
                      className="font-display text-2xl font-black italic"
                      style={{ color: feedbackMeta.color }}
                    >
                      {feedbackMeta.label}
                    </span>
                    <span className="font-mono-num mt-1 text-sm font-bold text-[#495276]">
                      {latestFeedback?.score.toLocaleString("pt-BR")} pts
                    </span>
                  </>
                ) : (
                  <>
                    <Sparkles className="mb-1.5 h-7 w-7 text-[#FF1E8A]" />
                    <span className="font-display text-base font-black text-[#10142A]">
                      Pronto para dançar
                    </span>
                    <span className="font-mono-num mt-1 text-xs font-bold text-[#5E678C]">
                      {accel.mag.toFixed(1)} m/s²
                    </span>
                  </>
                )}
              </div>
            </div>

            {/* Telemetria 3 eixos */}
            <div className="grid w-full grid-cols-3 gap-2.5">
              {(["x", "y", "z"] as const).map((axis) => (
                <div
                  key={axis}
                  className="rounded-2xl border border-white bg-white/85 px-3 py-2.5 shadow-sm"
                >
                  <span className="block text-[10px] font-bold uppercase text-[#5E678C]">
                    Eixo {axis}
                  </span>
                  <span className="font-mono-num text-sm font-black text-[#10142A]">
                    {accel[axis].toFixed(2)}
                  </span>
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={handleSimulateBurst}
              className="w-full rounded-full border border-[#DCE4F7] bg-white px-4 py-2.5 text-xs font-bold text-[#10142A] shadow-sm transition hover:border-[#00C2FF]"
            >
              Testar Pulso de Movimento (Simular Shake)
            </button>
          </div>
        )}
      </section>

      {/* Rodapé */}
      <footer className="flex items-center justify-between border-t border-[#DCE4F7] pt-3 text-xs font-semibold text-[#5E678C]">
        <span>Player ID: {playerId.slice(0, 10)}</span>
        <span className="font-mono-num">{packetsSent} pacotes enviados</span>
      </footer>
    </main>
  );
}
