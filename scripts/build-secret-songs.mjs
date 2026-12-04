import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const SECRET_TRACKS = [
  {
    slug: "bostologia",
    title: "Bostologia",
    artist: "Goat Singer ft. Marco Girl",
    bpm: 130,
    difficulty: 2,
    coaches: 1,
    accentColor: "#FFD426",
    secondaryColor: "#FF2E88",
    year: 2026,
    soundcloudUrl:
      "https://soundcloud.com/picasso-songs-001/bostologia?si=2aa4113c65ce4f61be5105e76778c6cf&utm_source=clipboard&utm_medium=text&utm_campaign=social_sharing",
    videoQueries: [
      "Just Dance 3 Baby Justin Bieber gameplay",
      "Just Dance Baby Justin Bieber gameplay",
    ],
  },
  {
    slug: "pra-sempre-marco",
    title: "Pra Sempre Marco",
    artist: "Goat Singer",
    bpm: 130,
    difficulty: 3,
    coaches: 1,
    accentColor: "#FFD426",
    secondaryColor: "#A855F7",
    year: 2026,
    soundcloudUrl:
      "https://soundcloud.com/picasso-songs-001/pra-sempre-marco?si=a97e19f630d34e838e64c1a7308c4cf5&utm_source=clipboard&utm_medium=text&utm_campaign=social_sharing",
    videoQueries: [
      "Just Dance Mary on a Cross Ghost gameplay",
      "Mary on a Cross Just Dance gameplay",
    ],
  },
];

const PICTOGRAM_ARCHETYPES = [
  {
    id: "move_up",
    dir: { x: 0.15, y: 1.0, z: 0.15 },
    energy: 6.8,
    svg: (accent, sec) =>
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><defs><linearGradient id="g" x1="0" y1="1" x2="0" y2="0"><stop offset="0%" stop-color="${sec}"/><stop offset="100%" stop-color="${accent}"/></linearGradient></defs><circle cx="64" cy="64" r="54" fill="#0B1024" fill-opacity="0.72" stroke="url(#g)" stroke-width="5"/><path d="M64 26 L94 58 L76 58 L76 98 L52 98 L52 58 L34 58 Z" fill="url(#g)"/></svg>`,
  },
  {
    id: "move_right",
    dir: { x: 1.0, y: 0.2, z: 0.15 },
    energy: 7.4,
    svg: (accent, sec) =>
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="${sec}"/><stop offset="100%" stop-color="${accent}"/></linearGradient></defs><circle cx="64" cy="64" r="54" fill="#0B1024" fill-opacity="0.72" stroke="url(#g)" stroke-width="5"/><path d="M102 64 L70 34 L70 52 L28 52 L28 76 L70 76 L70 94 Z" fill="url(#g)"/></svg>`,
  },
  {
    id: "move_left",
    dir: { x: -1.0, y: 0.2, z: 0.15 },
    energy: 7.4,
    svg: (accent, sec) =>
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><defs><linearGradient id="g" x1="1" y1="0" x2="0" y2="0"><stop offset="0%" stop-color="${sec}"/><stop offset="100%" stop-color="${accent}"/></linearGradient></defs><circle cx="64" cy="64" r="54" fill="#0B1024" fill-opacity="0.72" stroke="url(#g)" stroke-width="5"/><path d="M26 64 L58 34 L58 52 L100 52 L100 76 L58 76 L58 94 Z" fill="url(#g)"/></svg>`,
  },
  {
    id: "move_down",
    dir: { x: 0.0, y: -1.0, z: 0.25 },
    energy: 8.2,
    svg: (accent, sec) =>
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${sec}"/><stop offset="100%" stop-color="${accent}"/></linearGradient></defs><circle cx="64" cy="64" r="54" fill="#0B1024" fill-opacity="0.72" stroke="url(#g)" stroke-width="5"/><path d="M64 102 L94 70 L76 70 L76 30 L52 30 L52 70 L34 70 Z" fill="url(#g)"/></svg>`,
  },
  {
    id: "gold_burst",
    dir: { x: 0.45, y: 0.88, z: 0.2 },
    energy: 10.2,
    svg: () =>
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><circle cx="64" cy="64" r="56" fill="#1F1600" fill-opacity="0.82" stroke="#FFD426" stroke-width="6"/><polygon points="64,14 77,46 112,46 84,67 95,102 64,81 33,102 44,67 16,46 51,46" fill="#FFD426"/></svg>`,
  },
];

function getDurationSec(filePath) {
  const out = execFileSync(
    "ffprobe",
    [
      "-v",
      "error",
      "-show_entries",
      "format=duration",
      "-of",
      "default=noprint_wrappers=1:nokey=1",
      filePath,
    ],
    { encoding: "utf8" }
  ).trim();
  const sec = Number.parseFloat(out);
  if (!Number.isFinite(sec) || sec <= 1) {
    throw new Error(`Duração inválida em ${filePath}`);
  }
  return sec;
}

function buildSecretTrack(track, rootDir) {
  const songDir = path.join(rootDir, track.slug);
  const pictosDir = path.join(songDir, "pictos");
  fs.mkdirSync(pictosDir, { recursive: true });

  const audioPath = path.join(songDir, "audio.mp3");
  const previewPath = path.join(songDir, "preview.mp3");
  const coverPath = path.join(songDir, "cover.jpg");
  const finalVideoPath = path.join(songDir, "video.mp4");

  const rawScAudio = path.join(songDir, "_sc_audio.mp3");
  const rawScThumb = path.join(songDir, "_sc_audio.jpg");
  const rawYtVideo = path.join(songDir, "_raw_video.mp4");
  const rawYtThumb = path.join(songDir, "_raw_video.jpg");

  // 1. Baixa o áudio oficial do SoundCloud + capa original
  console.log(`[SoundCloud] Baixando áudio + capa de ${track.slug}...`);
  for (const f of fs.readdirSync(songDir)) {
    if (f.startsWith("_")) fs.rmSync(path.join(songDir, f), { force: true });
  }

  execFileSync(
    "yt-dlp",
    [
      track.soundcloudUrl,
      "-x",
      "--audio-format",
      "mp3",
      "--audio-quality",
      "0",
      "--write-thumbnail",
      "--convert-thumbnails",
      "jpg",
      "-o",
      path.join(songDir, "_sc_audio.%(ext)s"),
    ],
    { stdio: "inherit", timeout: 120000 }
  );

  if (!fs.existsSync(rawScAudio)) {
    throw new Error(`Falha ao baixar áudio do SoundCloud para ${track.slug}`);
  }

  // Normaliza audio.mp3 e gera preview.mp3 de 25s
  console.log(`[ffmpeg] Normalizando audio.mp3 e preview.mp3 de ${track.slug}...`);
  execFileSync(
    "ffmpeg",
    [
      "-y",
      "-i",
      rawScAudio,
      "-af",
      "loudnorm=I=-15:TP=-1.5:LRA=11",
      "-b:a",
      "192k",
      audioPath,
    ],
    { stdio: "ignore", timeout: 60000 }
  );

  const audioDurationSec = getDurationSec(audioPath);
  const previewStart = Math.max(0, Math.min(20, audioDurationSec * 0.25));
  const previewLen = Math.min(25, Math.max(8, audioDurationSec - previewStart));

  execFileSync(
    "ffmpeg",
    [
      "-y",
      "-ss",
      previewStart.toFixed(2),
      "-i",
      audioPath,
      "-t",
      previewLen.toFixed(2),
      "-af",
      `afade=t=in:st=0:d=1.0,afade=t=out:st=${Math.max(
        0.5,
        previewLen - 1.5
      ).toFixed(2)}:d=1.5`,
      "-b:a",
      "160k",
      previewPath,
    ],
    { stdio: "ignore", timeout: 30000 }
  );

  if (fs.existsSync(rawScThumb) && fs.statSync(rawScThumb).size > 3000) {
    fs.renameSync(rawScThumb, coverPath);
  }

  // 2. Baixa vídeo base da coreografia do YouTube em 720p MP4
  let gotVideo = false;
  for (const q of track.videoQueries) {
    try {
      console.log(`[YouTube] Baixando coreografia base para ${track.slug}: "${q}"...`);
      execFileSync(
        "yt-dlp",
        [
          `ytsearch1:${q}`,
          "--js-runtimes",
          "node",
          "-f",
          "bestvideo[height<=720][vcodec^=avc1]+bestaudio[ext=m4a]/best[height<=720][ext=mp4]/best[ext=mp4]",
          "--merge-output-format",
          "mp4",
          "--no-playlist",
          "--retries",
          "4",
          "--write-thumbnail",
          "--convert-thumbnails",
          "jpg",
          "-o",
          path.join(songDir, "_raw_video.%(ext)s"),
        ],
        { stdio: "inherit", timeout: 180000 }
      );
      if (fs.existsSync(rawYtVideo) && fs.statSync(rawYtVideo).size > 200000) {
        gotVideo = true;
        break;
      }
    } catch (err) {
      console.warn(`[retry] ${track.slug}: ${err.message}`);
    }
  }
  if (!gotVideo) {
    throw new Error(`Falha ao baixar vídeo base para ${track.slug}`);
  }

  if (!fs.existsSync(coverPath) || fs.statSync(coverPath).size < 3000) {
    if (fs.existsSync(rawYtThumb) && fs.statSync(rawYtThumb).size > 3000) {
      fs.renameSync(rawYtThumb, coverPath);
    } else {
      execFileSync(
        "ffmpeg",
        ["-y", "-ss", "20", "-i", rawYtVideo, "-frames:v", "1", "-q:v", "2", coverPath],
        { stdio: "ignore" }
      );
    }
  }

  // 3. Troca 100% limpa do áudio: remove áudio original (-map 0:v:0 -map 1:a:0) e ajusta à duração do SoundCloud
  console.log(
    `[ffmpeg] Substituindo áudio original pelo do SoundCloud em ${track.slug} (${audioDurationSec.toFixed(1)}s)...`
  );
  try {
    execFileSync(
      "ffmpeg",
      [
        "-y",
        "-stream_loop",
        "-1",
        "-i",
        rawYtVideo,
        "-i",
        audioPath,
        "-map",
        "0:v:0",
        "-map",
        "1:a:0",
        "-c:v",
        "copy",
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-t",
        audioDurationSec.toFixed(3),
        "-movflags",
        "+faststart",
        finalVideoPath,
      ],
      { stdio: "ignore", timeout: 120000 }
    );
  } catch {
    // Re-encode fallback caso stream copy falhe com -stream_loop
    execFileSync(
      "ffmpeg",
      [
        "-y",
        "-stream_loop",
        "-1",
        "-i",
        rawYtVideo,
        "-i",
        audioPath,
        "-map",
        "0:v:0",
        "-map",
        "1:a:0",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "23",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-t",
        audioDurationSec.toFixed(3),
        "-movflags",
        "+faststart",
        finalVideoPath,
      ],
      { stdio: "ignore", timeout: 240000 }
    );
  }

  // Limpa arquivos temporários
  for (const f of fs.readdirSync(songDir)) {
    if (f.startsWith("_")) fs.rmSync(path.join(songDir, f), { force: true });
  }

  // 4. Pictogramas + Metadados secretos + Timeline BPM/Gold Moves
  for (const arch of PICTOGRAM_ARCHETYPES) {
    fs.writeFileSync(
      path.join(pictosDir, `${arch.id}.svg`),
      arch.svg(track.accentColor, track.secondaryColor),
      "utf8"
    );
  }

  const durationMs = Math.round(getDurationSec(finalVideoPath) * 1000);

  fs.writeFileSync(
    path.join(songDir, "songdesc.json"),
    JSON.stringify(
      {
        Title: track.title,
        Artist: track.artist,
        BPM: track.bpm,
        Difficulty: track.difficulty,
        NumCoach: track.coaches,
        DurationMs: durationMs,
        AccentColor: track.accentColor,
        SecondaryColor: track.secondaryColor,
        Year: track.year,
        secret: true,
        secretCode: "bostologia",
        edition: "SECRET EDITION",
      },
      null,
      2
    ),
    "utf8"
  );

  const msPerTick = 60000 / track.bpm / 24;
  const stepTicks = 4 * 24;
  const totalTicks = Math.floor((durationMs - 2000) / msPerTick);
  const startIntroTicks = Math.round(3000 / msPerTick);
  const goldTargets = [
    Math.round(totalTicks * 0.34),
    Math.round(totalTicks * 0.62),
    Math.round(totalTicks * 0.85),
  ];

  const clips = [];
  let idx = 0;
  for (let t = startIntroTicks; t + stepTicks < totalTicks; t += stepTicks) {
    const isGold = goldTargets.some((gt) => Math.abs(t - gt) < stepTicks * 0.55);
    const arch = isGold
      ? PICTOGRAM_ARCHETYPES[PICTOGRAM_ARCHETYPES.length - 1]
      : PICTOGRAM_ARCHETYPES[idx % (PICTOGRAM_ARCHETYPES.length - 1)];

    clips.push({
      __class: "PictogramClip",
      StartTime: t,
      Duration: Math.round(stepTicks * 0.85),
      PictoPath: `pictos/${arch.id}.svg`,
    });
    clips.push({
      __class: "MotionClip",
      StartTime: Math.max(0, t - 6),
      Duration: Math.round(stepTicks * 0.78),
      ClassifierPath: `${arch.id}.msm`,
      GoldMove: isGold ? 1 : 0,
      CoachId: 0,
      ExpectedDirection: arch.dir,
      TargetEnergy: arch.energy,
    });
    if (isGold) {
      clips.push({
        __class: "GoldEffectClip",
        StartTime: t,
        Duration: Math.round(stepTicks * 0.9),
        EffectType: 1,
      });
    }
    idx += 1;
  }

  fs.writeFileSync(
    path.join(songDir, "dtape.json"),
    JSON.stringify({ Clips: clips }, null, 2),
    "utf8"
  );

  console.log(
    `[SECRET OK] ${track.slug}: ${(durationMs / 1000).toFixed(1)}s | ${idx} passos | cover=${fs.existsSync(coverPath)}`
  );
}

const rootDir = path.join(process.cwd(), "public", "songs");
fs.mkdirSync(rootDir, { recursive: true });

for (const track of SECRET_TRACKS) {
  buildSecretTrack(track, rootDir);
}
console.log("Pack secreto Bostologia pronto!");
