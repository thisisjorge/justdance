"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import {
  computeNtpSample,
  selectBestOffset,
  type NtpSample,
} from "@/lib/sync/clockSync";

export interface ClockSyncState {
  offsetMs: number;
  rttMs: number;
  isSynced: boolean;
  sampleCount: number;
}

interface UseClockSyncOptions {
  channel: RealtimeChannel | null;
  playerId: string | null;
  isHost: boolean;
  isConnected: boolean;
}

/**
 * Sincronização de relógio estilo NTP entre o Host da sala e os clientes
 * via Supabase Realtime Broadcast (`clock_ping` / `clock_pong`).
 *
 * `hostTime = localTime + offsetMs`
 */
export function useClockSync({
  channel,
  playerId,
  isHost,
  isConnected,
}: UseClockSyncOptions) {
  const [syncState, setSyncState] = useState<ClockSyncState>({
    offsetMs: 0,
    rttMs: 0,
    isSynced: isHost,
    sampleCount: 0,
  });

  const samplesRef = useRef<NtpSample[]>([]);
  const offsetRef = useRef(0);

  useEffect(() => {
    if (isHost) {
      offsetRef.current = 0;
      setSyncState({
        offsetMs: 0,
        rttMs: 0,
        isSynced: true,
        sampleCount: 1,
      });
    }
  }, [isHost]);

  const sendBurst = useCallback(() => {
    if (!channel || !playerId || isHost || !isConnected) return;

    for (let i = 0; i < 4; i++) {
      window.setTimeout(() => {
        void channel.send({
          type: "broadcast",
          event: "clock_ping",
          payload: {
            requesterId: playerId,
            t0: Date.now(),
          },
        });
      }, i * 180);
    }
  }, [channel, playerId, isHost, isConnected]);

  useEffect(() => {
    if (!channel || !isConnected) return;

    if (isHost) {
      const sub = channel.on(
        "broadcast",
        { event: "clock_ping" },
        ({ payload }) => {
          const t1 = Date.now();
          const data = payload as { requesterId?: string; t0?: number };
          if (!data?.requesterId || typeof data.t0 !== "number") return;

          void channel.send({
            type: "broadcast",
            event: "clock_pong",
            payload: {
              requesterId: data.requesterId,
              t0: data.t0,
              t1,
              t2: Date.now(),
            },
          });
        }
      );
      return () => {
        void sub;
      };
    }

    const sub = channel.on(
      "broadcast",
      { event: "clock_pong" },
      ({ payload }) => {
        const t3 = Date.now();
        const data = payload as {
          requesterId?: string;
          t0?: number;
          t1?: number;
          t2?: number;
        };
        if (
          data?.requesterId !== playerId ||
          typeof data.t0 !== "number" ||
          typeof data.t1 !== "number" ||
          typeof data.t2 !== "number"
        ) {
          return;
        }

        const sample = computeNtpSample(data.t0, data.t1, data.t2, t3);
        samplesRef.current = [...samplesRef.current.slice(-11), sample];
        const best = selectBestOffset(samplesRef.current);
        offsetRef.current = best.offsetMs;

        setSyncState({
          offsetMs: best.offsetMs,
          rttMs: best.rttMs,
          isSynced: true,
          sampleCount: samplesRef.current.length,
        });
      }
    );

    sendBurst();
    const interval = window.setInterval(sendBurst, 10000);

    return () => {
      window.clearInterval(interval);
      void sub;
    };
  }, [channel, isHost, isConnected, playerId, sendBurst]);

  const getHostNowMs = useCallback(() => {
    return Date.now() + offsetRef.current;
  }, []);

  const toLocalTimeMs = useCallback((hostTimestampMs: number) => {
    return hostTimestampMs - offsetRef.current;
  }, []);

  return {
    ...syncState,
    resync: sendBurst,
    getHostNowMs,
    toLocalTimeMs,
  };
}
