import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let browserClient: SupabaseClient | null = null;

export function isSupabaseConfigured(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return Boolean(
    url &&
      key &&
      !url.includes("your-project-ref") &&
      !key.includes("your-supabase-anon-key")
  );
}

export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured()) {
    return null;
  }

  if (!browserClient) {
    browserClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
        },
        realtime: {
          params: {
            eventsPerSecond: 40,
          },
        },
      }
    );
  }

  return browserClient;
}

const LOCAL_USER_KEY = "justparty_local_uid";

function getOrCreateLocalUid(): string {
  if (typeof window === "undefined") {
    return "00000000-0000-4000-8000-000000000001";
  }

  const existing = window.localStorage.getItem(LOCAL_USER_KEY);
  if (existing) return existing;

  const generated =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `local-${Math.random().toString(36).slice(2, 10)}`;

  window.localStorage.setItem(LOCAL_USER_KEY, generated);
  return generated;
}

/**
 * Garante sessão anônima no Supabase Auth ou retorna um UID local em modo demo.
 */
export async function ensureAnonymousAuth(): Promise<{
  userId: string;
  isDemo: boolean;
}> {
  const client = getSupabaseClient();
  if (!client) {
    return { userId: getOrCreateLocalUid(), isDemo: true };
  }

  try {
    const { data: sessionData } = await client.auth.getSession();
    if (sessionData.session?.user?.id) {
      return { userId: sessionData.session.user.id, isDemo: false };
    }

    const { data, error } = await client.auth.signInAnonymously();
    if (error || !data.user) {
      return { userId: getOrCreateLocalUid(), isDemo: true };
    }

    return { userId: data.user.id, isDemo: false };
  } catch {
    return { userId: getOrCreateLocalUid(), isDemo: true };
  }
}
