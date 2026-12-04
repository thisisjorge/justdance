"use client";

import { useEffect, useRef, useState } from "react";
import { Send } from "lucide-react";
import type { ChatMessage, ReactionKey } from "@/lib/dance-engine/types";

interface PartyChatProps {
  messages: ChatMessage[];
  onSendMessage: (text: string) => void;
  onSendReaction: (key: ReactionKey, label: string) => void;
  disabled?: boolean;
}

const QUICK_REACTIONS: Array<{
  key: ReactionKey;
  emoji: string;
  label: string;
}> = [
  { key: "airhorn", emoji: "📢", label: "Buzina" },
  { key: "fire", emoji: "🔥", label: "Fogo" },
  { key: "applause", emoji: "👏", label: "Aplausos" },
  { key: "laugh", emoji: "😂", label: "Risos" },
  { key: "fail", emoji: "💀", label: "Errou!" },
  { key: "crown", emoji: "👑", label: "Coroa" },
];

export function PartyChat({
  messages,
  onSendMessage,
  onSendReaction,
  disabled = false,
}: PartyChatProps) {
  const [draft, setDraft] = useState("");
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages.length]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim() || disabled) return;
    onSendMessage(draft);
    setDraft("");
  };

  return (
    <aside className="flex h-72 flex-col rounded-2xl border border-white/25 bg-black/75 text-white backdrop-blur-xl">
      <div className="grid grid-cols-3 gap-1 border-b border-white/10 p-2">
        {QUICK_REACTIONS.map((item) => (
          <button
            key={item.key}
            type="button"
            disabled={disabled}
            onClick={() =>
              onSendReaction(item.key, `${item.emoji} ${item.label}`)
            }
            className="flex items-center justify-center gap-1 rounded-lg bg-white/10 px-1.5 py-1 text-[10px] font-bold text-white transition hover:bg-white/20 active:scale-95 disabled:opacity-50"
          >
            <span>{item.emoji}</span>
            <span className="truncate">{item.label}</span>
          </button>
        ))}
      </div>

      <div
        ref={scrollRef}
        className="flex-1 space-y-1.5 overflow-y-auto px-3 py-2 text-[11px]"
      >
        {messages.length === 0 ? (
          <p className="py-4 text-center text-white/50">
            Reaja ou mande mensagens ao vivo!
          </p>
        ) : (
          messages.map((msg) => (
            <div key={msg.id} className="rounded-lg bg-white/10 px-2 py-1">
              <span className="font-bold text-[#00C2FF]">
                {msg.nickname}:{" "}
              </span>
              <span className="text-white/95">{msg.content}</span>
            </div>
          ))
        )}
      </div>

      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-1.5 border-t border-white/10 p-2"
      >
        <input
          type="text"
          maxLength={140}
          disabled={disabled}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Mandar reação..."
          className="min-w-0 flex-1 rounded-xl bg-white/10 px-2.5 py-1.5 text-[11px] text-white placeholder-white/40 outline-none focus:ring-1 focus:ring-[#00C2FF]"
        />
        <button
          type="submit"
          disabled={disabled || !draft.trim()}
          aria-label="Enviar mensagem"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-[#FF1E8A] text-white disabled:opacity-40"
        >
          <Send className="h-3.5 w-3.5" />
        </button>
      </form>
    </aside>
  );
}
