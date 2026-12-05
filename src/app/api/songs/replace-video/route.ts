import path from "node:path";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

interface ReplaceBody {
  slug?: string;
  url?: string;
}

interface ReplacePipelineResult {
  ok: boolean;
  slug?: string;
  width?: number;
  height?: number;
  fps?: number;
  durationMs?: number;
  trimmed?: boolean;
  windows?: number;
  goldMoves?: number;
  secretAudioPreserved?: boolean;
  error?: string;
}

function isValidYoutubeUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    const host = u.hostname.toLowerCase();
    return (
      host === "youtu.be" ||
      host === "youtube.com" ||
      host.endsWith(".youtube.com")
    );
  } catch {
    return false;
  }
}

async function runReplacePipeline(
  slug: string,
  url: string,
  timeoutMs = 360000
): Promise<ReplacePipelineResult> {
  const { spawn } = await import("node:child_process");
  return new Promise((resolve, reject) => {
    const scriptPath = path.join(
      process.cwd(),
      "scripts",
      "download-and-process.py"
    );
    const child = spawn(
      "python",
      [scriptPath, "--mode", "replace-video", "--slug", slug, "--url", url],
      {
        cwd: process.cwd(),
        stdio: ["ignore", "pipe", "pipe"],
      }
    );

    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(
        new Error("Tempo limite excedido (6min) ao substituir vídeo da música.")
      );
    }, timeoutMs);

    child.stdout.on("data", (d) => {
      stdout += d.toString();
    });
    child.stderr.on("data", (d) => {
      stderr += d.toString();
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      const lines = stdout
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      const lastLine = lines[lines.length - 1] ?? "";
      let parsed: ReplacePipelineResult | null = null;
      if (lastLine.startsWith("{")) {
        try {
          parsed = JSON.parse(lastLine) as ReplacePipelineResult;
        } catch {
          parsed = null;
        }
      }

      if (code === 0 && parsed?.ok) {
        resolve(parsed);
        return;
      }

      const reason =
        parsed?.error ||
        stderr.trim().slice(-400) ||
        lastLine ||
        `Pipeline saiu com código ${code}`;
      reject(new Error(reason));
    });
  });
}

export async function POST(req: Request) {
  const isLocalDev =
    process.env.NODE_ENV === "development" &&
    !process.env.NEXT_PUBLIC_MEDIA_BASE_URL &&
    !process.env.CF_PAGES;

  if (!isLocalDev) {
    return NextResponse.json(
      {
        error:
          "A troca de vídeo por link do YouTube (Python/yt-dlp/ffmpeg) está disponível apenas rodando localmente (npm run dev). Após trocar localmente, execute `npm run catalog:build && npm run sync:r2`.",
      },
      { status: 501 }
    );
  }

  try {
    const body = (await req.json()) as ReplaceBody;
    const slug = (body.slug || "").trim();
    const url = (body.url || "").trim();

    if (!slug || !/^[a-z0-9-_]+$/i.test(slug)) {
      return NextResponse.json(
        { error: "Identificador (slug) da música inválido." },
        { status: 400 }
      );
    }

    if (!isValidYoutubeUrl(url)) {
      return NextResponse.json(
        { error: "Cole uma URL válida do YouTube (youtube.com ou youtu.be)." },
        { status: 400 }
      );
    }

    const result = await runReplacePipeline(slug, url);

    return NextResponse.json({
      ok: true,
      slug: result.slug ?? slug,
      resolution:
        result.width && result.height
          ? `${result.width}x${result.height}`
          : undefined,
      fps: result.fps,
      durationMs: result.durationMs,
      trimmed: Boolean(result.trimmed),
      windows: result.windows ?? 0,
      goldMoves: result.goldMoves ?? 0,
      secretAudioPreserved: Boolean(result.secretAudioPreserved),
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Falha ao substituir o vídeo da música.",
      },
      { status: 500 }
    );
  }
}
