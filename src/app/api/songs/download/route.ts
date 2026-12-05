import path from "node:path";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

interface DownloadBody {
  query?: string;
  title?: string;
  artist?: string;
  bpm?: number;
  difficulty?: number;
  coaches?: number;
}

interface PipelineResult {
  ok: boolean;
  slug?: string;
  title?: string;
  durationMs?: number;
  width?: number;
  height?: number;
  fps?: number;
  trimmed?: boolean;
  windows?: number;
  goldMoves?: number;
  error?: string;
}

function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

async function runDownloadPipeline(
  args: string[],
  timeoutMs = 360000
): Promise<PipelineResult> {
  const { spawn } = await import("node:child_process");
  return new Promise((resolve, reject) => {
    const scriptPath = path.join(
      process.cwd(),
      "scripts",
      "download-and-process.py"
    );
    const child = spawn("python", [scriptPath, ...args], {
      cwd: process.cwd(),
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(
        new Error(
          "Tempo limite excedido (6min) no pipeline HD + Auto-Trim + Poses."
        )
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
      let parsed: PipelineResult | null = null;
      if (lastLine.startsWith("{")) {
        try {
          parsed = JSON.parse(lastLine) as PipelineResult;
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
          "O download automático do YouTube (Python/yt-dlp) está disponível apenas em desenvolvimento local (npm run dev). Baixe localmente e rode `npm run catalog:build && npm run sync:r2`.",
      },
      { status: 501 }
    );
  }

  try {
    const body = (await req.json()) as DownloadBody;
    const rawQuery = (body.query || "").trim();
    if (rawQuery.length < 2) {
      return NextResponse.json(
        { error: "Informe o nome da música (mínimo 2 caracteres)." },
        { status: 400 }
      );
    }

    const title = (body.title || rawQuery).trim();
    const artist = (body.artist || "Just Dance+").trim();
    const bpm = Math.max(70, Math.min(185, Math.round(Number(body.bpm || 124))));
    const difficulty = Math.max(
      1,
      Math.min(4, Math.round(Number(body.difficulty || 2)))
    );
    const coaches = Math.max(
      1,
      Math.min(4, Math.round(Number(body.coaches || 1)))
    );
    const slug = slugify(title) || `song-${Date.now()}`;

    const result = await runDownloadPipeline([
      "--mode",
      "download",
      "--query",
      rawQuery,
      "--slug",
      slug,
      "--title",
      title,
      "--artist",
      artist,
      "--bpm",
      String(bpm),
      "--difficulty",
      String(difficulty),
      "--coaches",
      String(coaches),
    ]);

    return NextResponse.json({
      ok: true,
      slug: result.slug ?? slug,
      title: result.title ?? title,
      durationMs: result.durationMs ?? 180000,
      resolution:
        result.width && result.height
          ? `${result.width}x${result.height}`
          : undefined,
      fps: result.fps,
      trimmed: Boolean(result.trimmed),
      steps: result.windows ?? 0,
      goldMoves: result.goldMoves ?? 0,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Falha ao baixar e processar música solicitada.",
      },
      { status: 500 }
    );
  }
}
