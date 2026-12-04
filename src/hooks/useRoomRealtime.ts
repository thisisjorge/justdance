"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import {
  ensureAnonymousAuth,
  getSupabaseClient,
  isSupabaseConfigured,
} from "@/lib/supabase/client";
import {
  PLAYER_NEON_COLORS,
  type ChatMessage,
  type LeaderboardEntry,
  type MotionSample,
  type PlayerRole,
  type RatingOrGold,
  type ReactionKey,
  type RoomPlayer,
  type UbiArtSong,
} from "@/lib/dance-engine/types";

export interface PlaybackStartPayload {
  songId: string;
  customSong?: UbiArtSong;
  startAtHostMs: number;
  initiatorId: string;
}

export interface MobileMotionPayload {
  playerId: string;
  x: number;
  y: number;
  z: number;
  ts: number;
  seq: number;
}

export interface ScoreUpdatePayload {
  playerId: string;
  score: number;
  stars: number;
  isMegastar: boolean;
  combo: number;
  perfectCount: number;
  goldMovesHit: number;
  latestRating?: RatingOrGold;
}

export interface ReactionBroadcastPayload {
  id: string;
  playerId: string;
  nickname: string;
  reactionKey: ReactionKey;
  label: string;
}

interface UseRoomRealtimeOptions {
  roomCode: string;
  localPlayer: RoomPlayer | null;
  onMobileMotion?: (payload: MobileMotionPayload, sample: MotionSample) => void;
  onPlaybackStart?: (payload: PlaybackStartPayload) => void;
  onPlaybackStop?: () => void;
  onSongSelect?: (songId: string, customSong?: UbiArtSong) => void;
  onReaction?: (payload: ReactionBroadcastPayload) => void;
  onSecretUnlock?: (payload: { code: string; unlockedBy: string }) => void;
}

export function useRoomRealtime({
  roomCode,
  localPlayer,
  onMobileMotion,
  onPlaybackStart,
  onPlaybackStop,
  onSongSelect,
  onReaction,
  onSecretUnlock,
}: UseRoomRealtimeOptions) {
  const [channel, setChannel] = useState<RealtimeChannel | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [isDemoMode, setIsDemoMode] = useState(!isSupabaseConfigured());
  const [roomId, setRoomId] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [players, setPlayers] = useState<RoomPlayer[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [hostPlayerId, setHostPlayerId] = useState<string | null>(null);

  const callbacksRef = useRef({
    onMobileMotion,
    onPlaybackStart,
    onPlaybackStop,
    onSongSelect,
    onReaction,
    onSecretUnlock,
  });
  callbacksRef.current = {
    onMobileMotion,
    onPlaybackStart,
    onPlaybackStop,
    onSongSelect,
    onReaction,
    onSecretUnlock,
  };

  const localPlayerRef = useRef(localPlayer);
  localPlayerRef.current = localPlayer;

  const channelRef = useRef<RealtimeChannel | null>(null);

  // Atualiza um jogador localmente e reflete no estado
  const patchPlayerState = useCallback(
    (playerId: string, patch: Partial<RoomPlayer>) => {
      setPlayers((prev) =>
        prev.map((p) => (p.id === playerId ? { ...p, ...patch } : p))
      );
    },
    []
  );

  useEffect(() => {
    const normalizedCode = roomCode.toUpperCase();
    let cancelled = false;
    const supabase = getSupabaseClient();

    async function init() {
      const auth = await ensureAnonymousAuth();
      if (cancelled) return;
      setUserId(auth.userId);

      if (!supabase) {
        setIsDemoMode(true);
        setIsConnected(true);
        if (localPlayerRef.current) {
          setHostPlayerId(localPlayerRef.current.id);
          setPlayers([{ ...localPlayerRef.current, isHost: true }]);
        }
        return;
      }

      setIsDemoMode(false);

      // Upsert ou busca sala no Postgres
      let resolvedRoomId: string | null = null;
      let resolvedHostId: string | null = null;

      try {
        const { data: existingRoom } = await supabase
          .from("rooms")
          .select("id, host_player_id, current_song_id")
          .eq("code", normalizedCode)
          .maybeSingle();

        if (existingRoom) {
          resolvedRoomId = existingRoom.id;
          resolvedHostId = existingRoom.host_player_id;
        } else if (localPlayerRef.current) {
          const { data: inserted } = await supabase
            .from("rooms")
            .insert({
              code: normalizedCode,
              host_player_id: localPlayerRef.current.id,
              current_song_id: "default",
              status: "lobby",
            })
            .select("id, host_player_id")
            .maybeSingle();

          if (inserted) {
            resolvedRoomId = inserted.id;
            resolvedHostId = inserted.host_player_id;
          }
        }
      } catch {
        // Segue em modo realtime puro mesmo se tabelas não tiverem sido criadas ainda
      }

      if (cancelled) return;
      if (resolvedRoomId) setRoomId(resolvedRoomId);
      if (resolvedHostId) setHostPlayerId(resolvedHostId);

      // Carrega histórico recente de mensagens
      if (resolvedRoomId) {
        const { data: msgRows } = await supabase
          .from("messages")
          .select("id, player_id, nickname, content, type, reaction_key, created_at")
          .eq("room_id", resolvedRoomId)
          .order("created_at", { ascending: true })
          .limit(50);

        if (!cancelled && msgRows) {
          setMessages(
            msgRows.map((m) => ({
              id: m.id,
              playerId: m.player_id,
              nickname: m.nickname,
              content: m.content,
              type: m.type as ChatMessage["type"],
              reactionKey: (m.reaction_key as ReactionKey) ?? undefined,
              createdAt: m.created_at,
            }))
          );
        }
      }

      // Canal Realtime (Presence + Broadcast + Postgres Messages)
      const rtChannel = supabase.channel(`room:${normalizedCode}`, {
        config: {
          presence: { key: localPlayerRef.current?.id ?? auth.userId },
          broadcast: { self: true },
        },
      });

      rtChannel
        .on("presence", { event: "sync" }, () => {
          const state = rtChannel.presenceState<RoomPlayer>();
          const flat: RoomPlayer[] = [];
          for (const entries of Object.values(state)) {
            if (entries[0]) flat.push(entries[0]);
          }
          if (flat.length > 0) {
            // Ordena deterministicamente por id para definir host fallback
            flat.sort((a, b) => a.id.localeCompare(b.id));
            const fallbackHost = resolvedHostId ?? flat[0].id;
            const hostPresent = flat.some((p) => p.id === fallbackHost);
            const activeHost = hostPresent ? fallbackHost : flat[0].id;
            setHostPlayerId(activeHost);

            setPlayers((prev) => {
              const prevMap = new Map(prev.map((p) => [p.id, p]));
              let dancerSlot = 0;
              return flat.map((p) => {
                const existing = prevMap.get(p.id);
                const isDancer = p.role !== "spectator";
                const slotNum = isDancer ? ++dancerSlot : undefined;
                const slotColor = slotNum
                  ? PLAYER_NEON_COLORS[(slotNum - 1) % PLAYER_NEON_COLORS.length]
                  : p.color;

                return {
                  ...p,
                  color: slotColor,
                  slotNumber: slotNum,
                  coachIndex: existing?.coachIndex ?? p.coachIndex ?? 0,
                  caloriesBurned:
                    existing?.caloriesBurned ?? p.caloriesBurned ?? 0,
                  score: Math.max(p.score ?? 0, existing?.score ?? 0),
                  stars: Math.max(p.stars ?? 0, existing?.stars ?? 0),
                  isMegastar: p.isMegastar || existing?.isMegastar || false,
                  mobilePaired: p.mobilePaired || existing?.mobilePaired,
                  latestRating: existing?.latestRating ?? p.latestRating,
                  latestRatingAt: existing?.latestRatingAt ?? p.latestRatingAt,
                  isHost: p.id === activeHost,
                };
              });
            });
          }
        })
        .on("broadcast", { event: "mobile_motion" }, ({ payload }) => {
          const p = payload as MobileMotionPayload;
          if (!p?.playerId) return;
          const mag = Math.sqrt(p.x * p.x + p.y * p.y + p.z * p.z);
          const sample: MotionSample = {
            x: p.x,
            y: p.y,
            z: p.z,
            magnitude: mag,
            ts: p.ts,
            source: "mobile",
          };
          patchPlayerState(p.playerId, { mobilePaired: true });
          callbacksRef.current.onMobileMotion?.(p, sample);
        })
        .on("broadcast", { event: "score_update" }, ({ payload }) => {
          const p = payload as ScoreUpdatePayload;
          if (!p?.playerId) return;
          patchPlayerState(p.playerId, {
            score: p.score,
            stars: p.stars,
            isMegastar: p.isMegastar,
            combo: p.combo,
            perfectCount: p.perfectCount,
            goldMovesHit: p.goldMovesHit,
            latestRating: p.latestRating,
            latestRatingAt: p.latestRating ? Date.now() : undefined,
          });
        })
        .on("broadcast", { event: "playback_start" }, ({ payload }) => {
          callbacksRef.current.onPlaybackStart?.(
            payload as PlaybackStartPayload
          );
        })
        .on("broadcast", { event: "playback_stop" }, () => {
          callbacksRef.current.onPlaybackStop?.();
        })
        .on("broadcast", { event: "song_select" }, ({ payload }) => {
          const data = payload as { songId: string; customSong?: UbiArtSong };
          if (data?.songId) {
            callbacksRef.current.onSongSelect?.(data.songId, data.customSong);
          }
        })
        .on("broadcast", { event: "coach_select" }, ({ payload }) => {
          const data = payload as { playerId?: string; coachIndex?: number };
          if (data?.playerId && typeof data.coachIndex === "number") {
            patchPlayerState(data.playerId, { coachIndex: data.coachIndex });
          }
        })
        .on("broadcast", { event: "reaction" }, ({ payload }) => {
          callbacksRef.current.onReaction?.(
            payload as ReactionBroadcastPayload
          );
        })
        .on("broadcast", { event: "secret_unlock" }, ({ payload }) => {
          const data = payload as { code?: string; unlockedBy?: string };
          if (data?.code) {
            callbacksRef.current.onSecretUnlock?.({
              code: data.code,
              unlockedBy: data.unlockedBy || "Amigo",
            });
          }
        });

      if (resolvedRoomId) {
        rtChannel.on(
          "postgres_changes",
          {
            event: "INSERT",
            schema: "public",
            table: "messages",
            filter: `room_id=eq.${resolvedRoomId}`,
          },
          (change) => {
            const row = change.new as {
              id: string;
              player_id: string;
              nickname: string;
              content: string;
              type: ChatMessage["type"];
              reaction_key?: ReactionKey;
              created_at: string;
            };
            setMessages((prev) => {
              if (prev.some((m) => m.id === row.id)) return prev;
              return [
                ...prev.slice(-79),
                {
                  id: row.id,
                  playerId: row.player_id,
                  nickname: row.nickname,
                  content: row.content,
                  type: row.type,
                  reactionKey: row.reaction_key,
                  createdAt: row.created_at,
                },
              ];
            });
          }
        );
      }

      rtChannel.subscribe(async (status) => {
        if (cancelled) return;
        if (status === "SUBSCRIBED") {
          setIsConnected(true);
          if (localPlayerRef.current) {
            await rtChannel.track(localPlayerRef.current);
          }
        }
      });

      channelRef.current = rtChannel;
      setChannel(rtChannel);
    }

    void init();

    return () => {
      cancelled = true;
      if (channelRef.current && supabase) {
        void supabase.removeChannel(channelRef.current);
        channelRef.current = null;
      }
      setChannel(null);
      setIsConnected(false);
    };
  }, [roomCode, localPlayer?.id, patchPlayerState]);

  // Atualiza Presence quando o jogador local entra ou muda role
  useEffect(() => {
    if (!localPlayer) return;
    if (isDemoMode) {
      setHostPlayerId((prev) => prev ?? localPlayer.id);
      setPlayers((prev) => {
        const idx = prev.findIndex((p) => p.id === localPlayer.id);
        if (idx === -1) return [...prev, { ...localPlayer, isHost: true }];
        const next = [...prev];
        next[idx] = { ...next[idx], ...localPlayer };
        return next;
      });
      return;
    }

    if (channelRef.current && isConnected) {
      void channelRef.current.track(localPlayer);
    }
  }, [localPlayer, isConnected, isDemoMode]);

  // Escuta SSE /api/demo-motion no modo demo local para pareamento real de celular via túnel HTTPS
  useEffect(() => {
    if (!isDemoMode || typeof EventSource === "undefined") return;
    const normalizedCode = roomCode.toUpperCase();
    const es = new EventSource(
      `/api/demo-motion?room=${encodeURIComponent(normalizedCode)}`
    );

    es.onmessage = (event) => {
      try {
        const p = JSON.parse(event.data) as MobileMotionPayload;
        if (!p?.playerId) return;
        const mag = Math.sqrt(p.x * p.x + p.y * p.y + p.z * p.z);
        const sample: MotionSample = {
          x: p.x,
          y: p.y,
          z: p.z,
          magnitude: mag,
          ts: p.ts,
          source: "mobile",
        };
        const targetId = localPlayerRef.current?.id ?? p.playerId;
        patchPlayerState(targetId, { mobilePaired: true });
        callbacksRef.current.onMobileMotion?.(p, sample);
      } catch {
        // ignore malformed event
      }
    };

    return () => {
      es.close();
    };
  }, [isDemoMode, roomCode, patchPlayerState]);

  const broadcastScore = useCallback(
    (payload: ScoreUpdatePayload) => {
      patchPlayerState(payload.playerId, {
        score: payload.score,
        stars: payload.stars,
        isMegastar: payload.isMegastar,
        combo: payload.combo,
        perfectCount: payload.perfectCount,
        goldMovesHit: payload.goldMovesHit,
        latestRating: payload.latestRating,
        latestRatingAt: payload.latestRating ? Date.now() : undefined,
      });

      if (channelRef.current && isConnected) {
        void channelRef.current.send({
          type: "broadcast",
          event: "score_update",
          payload,
        });
      }
    },
    [isConnected, patchPlayerState]
  );

  const broadcastPlaybackStart = useCallback(
    (payload: PlaybackStartPayload) => {
      if (isDemoMode) {
        callbacksRef.current.onPlaybackStart?.(payload);
        return;
      }
      if (channelRef.current && isConnected) {
        void channelRef.current.send({
          type: "broadcast",
          event: "playback_start",
          payload,
        });
      }
    },
    [isConnected, isDemoMode]
  );

  const broadcastPlaybackStop = useCallback(() => {
    if (isDemoMode) {
      callbacksRef.current.onPlaybackStop?.();
      return;
    }
    if (channelRef.current && isConnected) {
      void channelRef.current.send({
        type: "broadcast",
        event: "playback_stop",
        payload: {},
      });
    }
  }, [isConnected, isDemoMode]);

  const broadcastSongSelect = useCallback(
    (songId: string, customSong?: UbiArtSong) => {
      if (isDemoMode) {
        callbacksRef.current.onSongSelect?.(songId, customSong);
        return;
      }
      if (channelRef.current && isConnected) {
        void channelRef.current.send({
          type: "broadcast",
          event: "song_select",
          payload: { songId, customSong },
        });
      }
    },
    [isConnected, isDemoMode]
  );

  const broadcastCoachSelect = useCallback(
    (targetPlayerId: string, coachIndex: number) => {
      patchPlayerState(targetPlayerId, { coachIndex });
      if (!isDemoMode && channelRef.current && isConnected) {
        void channelRef.current.send({
          type: "broadcast",
          event: "coach_select",
          payload: { playerId: targetPlayerId, coachIndex },
        });
      }
    },
    [isConnected, isDemoMode, patchPlayerState]
  );

  const broadcastSecretUnlock = useCallback(
    (code: string) => {
      const unlockedBy = localPlayerRef.current?.nickname ?? "Dançarino";
      if (!isDemoMode && channelRef.current && isConnected) {
        void channelRef.current.send({
          type: "broadcast",
          event: "secret_unlock",
          payload: { code, unlockedBy },
        });
      }
    },
    [isConnected, isDemoMode]
  );

  const sendChatMessage = useCallback(
    async (
      content: string,
      type: ChatMessage["type"] = "chat",
      reactionKey?: ReactionKey
    ) => {
      const sender = localPlayerRef.current;
      if (!sender || !content.trim()) return;

      const msg: ChatMessage = {
        id:
          typeof crypto !== "undefined" && "randomUUID" in crypto
            ? crypto.randomUUID()
            : `msg-${Date.now()}`,
        playerId: sender.id,
        nickname: sender.nickname,
        content: content.trim(),
        type,
        reactionKey,
        createdAt: new Date().toISOString(),
      };

      setMessages((prev) => [...prev.slice(-79), msg]);

      if (type === "reaction" && reactionKey) {
        const reactionPayload: ReactionBroadcastPayload = {
          id: msg.id,
          playerId: sender.id,
          nickname: sender.nickname,
          reactionKey,
          label: content.trim(),
        };
        if (isDemoMode) {
          callbacksRef.current.onReaction?.(reactionPayload);
        } else if (channelRef.current && isConnected) {
          void channelRef.current.send({
            type: "broadcast",
            event: "reaction",
            payload: reactionPayload,
          });
        }
      }

      const supabase = getSupabaseClient();
      if (supabase && roomId) {
        await supabase.from("messages").insert({
          id: msg.id,
          room_id: roomId,
          player_id: sender.id,
          nickname: sender.nickname,
          content: msg.content,
          type,
          reaction_key: reactionKey ?? null,
        });
      }
    },
    [isConnected, isDemoMode, roomId]
  );

  const saveLeaderboardEntry = useCallback(
    async (entry: {
      songId: string;
      songTitle: string;
      nickname: string;
      score: number;
      stars: number;
      isMegastar: boolean;
      perfectCount: number;
      goldMovesHit: number;
      inputMode: PlayerRole;
    }) => {
      const supabase = getSupabaseClient();
      if (!supabase) return;

      await supabase.from("leaderboard").insert({
        song_id: entry.songId,
        song_title: entry.songTitle,
        player_nickname: entry.nickname,
        user_id: userId,
        score: entry.score,
        stars: entry.stars,
        is_megastar: entry.isMegastar,
        perfect_count: entry.perfectCount,
        gold_moves_hit: entry.goldMovesHit,
        input_mode: entry.inputMode,
        room_code: roomCode.toUpperCase(),
      });
    },
    [roomCode, userId]
  );

  const fetchSongLeaderboard = useCallback(
    async (songId: string): Promise<LeaderboardEntry[]> => {
      const supabase = getSupabaseClient();
      if (!supabase) return [];

      const { data } = await supabase
        .from("leaderboard")
        .select("*")
        .eq("song_id", songId)
        .order("score", { ascending: false })
        .limit(10);

      return (data as LeaderboardEntry[]) ?? [];
    },
    []
  );

  return {
    channel,
    isConnected,
    isDemoMode,
    userId,
    players,
    messages,
    hostPlayerId,
    isHost: Boolean(localPlayer && hostPlayerId === localPlayer.id),
    patchPlayerState,
    broadcastScore,
    broadcastPlaybackStart,
    broadcastPlaybackStop,
    broadcastSongSelect,
    broadcastCoachSelect,
    broadcastSecretUnlock,
    sendChatMessage,
    saveLeaderboardEntry,
    fetchSongLeaderboard,
  };
}
