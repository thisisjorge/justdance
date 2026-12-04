import { execFile, execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const SONGS = [
  { slug: "rasputin", title: "Rasputin", artist: "Boney M.", bpm: 128, difficulty: 3, coaches: 1, accentColor: "#FF1E6E", secondaryColor: "#FFD000", year: 2010, queries: ["Just Dance 2 Rasputin gameplay", "Just Dance Rasputin Boney M gameplay"] },
  { slug: "timber", title: "Timber", artist: "Pitbull ft. Ke$ha", bpm: 130, difficulty: 2, coaches: 2, accentColor: "#FF7A00", secondaryColor: "#00D4FF", year: 2014, queries: ["Just Dance 2014 Timber gameplay", "Just Dance Timber Pitbull Kesha gameplay"] },
  { slug: "applause", title: "Applause", artist: "Lady Gaga", bpm: 140, difficulty: 3, coaches: 1, accentColor: "#00C2FF", secondaryColor: "#FF1E8A", year: 2014, queries: ["Just Dance 2014 Applause gameplay", "Just Dance Applause Lady Gaga gameplay"] },
  { slug: "bad-romance", title: "Bad Romance", artist: "Lady Gaga", bpm: 119, difficulty: 3, coaches: 1, accentColor: "#C800FF", secondaryColor: "#FF1E6E", year: 2015, queries: ["Just Dance 2015 Bad Romance gameplay", "Just Dance Bad Romance Lady Gaga gameplay"] },
  { slug: "lean-on", title: "Lean On", artist: "Major Lazer & DJ Snake", bpm: 98, difficulty: 2, coaches: 4, accentColor: "#00C9A7", secondaryColor: "#FF9F1C", year: 2017, queries: ["Just Dance 2017 Lean On gameplay", "Just Dance Lean On Major Lazer gameplay"] },
  { slug: "waka-waka", title: "Waka Waka (This Time for Africa)", artist: "Shakira", bpm: 127, difficulty: 2, coaches: 3, accentColor: "#22C55E", secondaryColor: "#FFD000", year: 2018, queries: ["Just Dance 2018 Waka Waka gameplay", "Just Dance Waka Waka Shakira gameplay"] },
  { slug: "gangnam-style", title: "Gangnam Style", artist: "PSY", bpm: 132, difficulty: 3, coaches: 2, accentColor: "#00B8FF", secondaryColor: "#FFD426", year: 2013, queries: ["Just Dance 4 Gangnam Style gameplay", "Just Dance Gangnam Style PSY gameplay"] },
  { slug: "party-rock-anthem", title: "Party Rock Anthem", artist: "LMFAO", bpm: 130, difficulty: 3, coaches: 1, accentColor: "#FF2E88", secondaryColor: "#A3FF12", year: 2012, queries: ["Just Dance 3 Party Rock Anthem gameplay", "Just Dance Party Rock Anthem LMFAO gameplay"] },
  { slug: "uptown-funk", title: "Uptown Funk", artist: "Mark Ronson ft. Bruno Mars", bpm: 115, difficulty: 2, coaches: 4, accentColor: "#FF9500", secondaryColor: "#FF1E8A", year: 2016, queries: ["Just Dance 2016 Uptown Funk gameplay", "Just Dance Uptown Funk Bruno Mars gameplay"] },
  { slug: "blinding-lights", title: "Blinding Lights", artist: "The Weeknd", bpm: 171, difficulty: 3, coaches: 1, accentColor: "#FF1E4D", secondaryColor: "#FFD000", year: 2021, queries: ["Just Dance 2021 Blinding Lights gameplay", "Just Dance Blinding Lights The Weeknd gameplay"] },
  { slug: "hey-ya", title: "Hey Ya!", artist: "Outkast", bpm: 159, difficulty: 2, coaches: 1, accentColor: "#22FF66", secondaryColor: "#FF1E8A", year: 2011, queries: ["Just Dance 2 Hey Ya gameplay", "Just Dance Hey Ya Outkast gameplay"] },
  { slug: "toxic", title: "Toxic", artist: "Britney Spears", bpm: 143, difficulty: 3, coaches: 1, accentColor: "#A855F7", secondaryColor: "#00E5FF", year: 2023, queries: ["Just Dance 2023 Toxic gameplay", "Just Dance 2 Toxic Britney Spears gameplay"] },
  { slug: "hips-dont-lie", title: "Hips Don't Lie", artist: "Shakira ft. Wyclef Jean", bpm: 100, difficulty: 2, coaches: 1, accentColor: "#FF5E3A", secondaryColor: "#FFD426", year: 2017, queries: ["Just Dance 2017 Hips Don't Lie gameplay", "Just Dance Hips Dont Lie Shakira gameplay"] },
  { slug: "despacito", title: "Despacito", artist: "Luis Fonsi & Daddy Yankee", bpm: 89, difficulty: 2, coaches: 4, accentColor: "#FF7A00", secondaryColor: "#FF2E88", year: 2018, queries: ["Just Dance 2018 Despacito gameplay", "Just Dance Despacito gameplay"] },
  { slug: "watch-me", title: "Watch Me (Whip / Nae Nae)", artist: "Silentó", bpm: 140, difficulty: 2, coaches: 4, accentColor: "#00E5FF", secondaryColor: "#A3FF12", year: 2017, queries: ["Just Dance 2017 Watch Me gameplay", "Just Dance Watch Me Whip Nae Nae gameplay"] },
  { slug: "animals", title: "Animals", artist: "Martin Garrix", bpm: 128, difficulty: 4, coaches: 2, accentColor: "#FF2E88", secondaryColor: "#7A2BFF", year: 2016, queries: ["Just Dance 2016 Animals Martin Garrix gameplay", "Just Dance Animals gameplay"] },
  { slug: "bang-bang", title: "Bang Bang", artist: "Jessie J, Ariana Grande & Nicki Minaj", bpm: 150, difficulty: 3, coaches: 3, accentColor: "#FF1E8A", secondaryColor: "#00C2FF", year: 2015, queries: ["Just Dance 2015 Bang Bang gameplay", "Just Dance Bang Bang Jessie J gameplay"] },
  { slug: "swish-swish", title: "Swish Swish", artist: "Katy Perry ft. Nicki Minaj", bpm: 120, difficulty: 2, coaches: 4, accentColor: "#FF9500", secondaryColor: "#9D4EDD", year: 2018, queries: ["Just Dance 2018 Swish Swish gameplay", "Just Dance Swish Swish Katy Perry gameplay"] },
  { slug: "i-gotta-feeling", title: "I Gotta Feeling", artist: "Black Eyed Peas", bpm: 128, difficulty: 2, coaches: 1, accentColor: "#00C2FF", secondaryColor: "#FFD426", year: 2016, queries: ["Just Dance 2016 I Gotta Feeling gameplay", "Just Dance I Gotta Feeling Black Eyed Peas gameplay"] },
  { slug: "ymca", title: "Y.M.C.A.", artist: "Village People", bpm: 127, difficulty: 1, coaches: 4, accentColor: "#FFD426", secondaryColor: "#FF2E88", year: 2014, queries: ["Just Dance 2014 YMCA gameplay", "Just Dance YMCA Village People gameplay"] },
  { slug: "call-me-maybe", title: "Call Me Maybe", artist: "Carly Rae Jepsen", bpm: 120, difficulty: 1, coaches: 1, accentColor: "#FF4D8D", secondaryColor: "#00E5FF", year: 2013, queries: ["Just Dance 4 Call Me Maybe gameplay", "Just Dance Call Me Maybe Carly Rae Jepsen gameplay"] },
  { slug: "starships", title: "Starships", artist: "Nicki Minaj", bpm: 125, difficulty: 2, coaches: 1, accentColor: "#EC4899", secondaryColor: "#22FF66", year: 2014, queries: ["Just Dance 2014 Starships gameplay", "Just Dance Starships Nicki Minaj gameplay"] },
  { slug: "daddy-cool", title: "Daddy Cool", artist: "Boney M.", bpm: 124, difficulty: 2, coaches: 1, accentColor: "#38BDF8", secondaryColor: "#FFD000", year: 2018, queries: ["Just Dance 2018 Daddy Cool gameplay", "Just Dance Daddy Cool Boney M gameplay"] },
  { slug: "taki-taki", title: "Taki Taki", artist: "DJ Snake ft. Selena Gomez, Ozuna, Cardi B", bpm: 96, difficulty: 2, coaches: 4, accentColor: "#F97316", secondaryColor: "#C800FF", year: 2020, queries: ["Just Dance 2020 Taki Taki gameplay", "Just Dance Taki Taki DJ Snake gameplay"] },
  { slug: "levitating", title: "Levitating", artist: "Dua Lipa", bpm: 103, difficulty: 2, coaches: 1, accentColor: "#A855F7", secondaryColor: "#FF2E88", year: 2022, queries: ["Just Dance 2022 Levitating gameplay", "Just Dance Levitating Dua Lipa gameplay"] },
];

const PICTOGRAM_ARCHETYPES = [
  {
    id: "move_up",
    dir: { x: 0.15, y: 1.0, z: 0.15 },
    energy: 6.8,
    svg: (accent, sec) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><defs><linearGradient id="g" x1="0" y1="1" x2="0" y2="0"><stop offset="0%" stop-color="${sec}"/><stop offset="100%" stop-color="${accent}"/></linearGradient></defs><circle cx="64" cy="64" r="54" fill="#0B1024" fill-opacity="0.72" stroke="url(#g)" stroke-width="5"/><path d="M64 26 L94 58 L76 58 L76 98 L52 98 L52 58 L34 58 Z" fill="url(#g)"/><path d="M40 104 Q64 90 88 104" fill="none" stroke="#FFFFFF" stroke-width="5" stroke-linecap="round"/></svg>`,
  },
  {
    id: "move_right",
    dir: { x: 1.0, y: 0.2, z: 0.15 },
    energy: 7.4,
    svg: (accent, sec) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="${sec}"/><stop offset="100%" stop-color="${accent}"/></linearGradient></defs><circle cx="64" cy="64" r="54" fill="#0B1024" fill-opacity="0.72" stroke="url(#g)" stroke-width="5"/><path d="M102 64 L70 34 L70 52 L28 52 L28 76 L70 76 L70 94 Z" fill="url(#g)"/><circle cx="34" cy="64" r="7" fill="#FFFFFF"/></svg>`,
  },
  {
    id: "move_left",
    dir: { x: -1.0, y: 0.2, z: 0.15 },
    energy: 7.4,
    svg: (accent, sec) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><defs><linearGradient id="g" x1="1" y1="0" x2="0" y2="0"><stop offset="0%" stop-color="${sec}"/><stop offset="100%" stop-color="${accent}"/></linearGradient></defs><circle cx="64" cy="64" r="54" fill="#0B1024" fill-opacity="0.72" stroke="url(#g)" stroke-width="5"/><path d="M26 64 L58 34 L58 52 L100 52 L100 76 L58 76 L58 94 Z" fill="url(#g)"/><circle cx="94" cy="64" r="7" fill="#FFFFFF"/></svg>`,
  },
  {
    id: "move_down",
    dir: { x: 0.0, y: -1.0, z: 0.25 },
    energy: 8.2,
    svg: (accent, sec) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${sec}"/><stop offset="100%" stop-color="${accent}"/></linearGradient></defs><circle cx="64" cy="64" r="54" fill="#0B1024" fill-opacity="0.72" stroke="url(#g)" stroke-width="5"/><path d="M64 102 L94 70 L76 70 L76 30 L52 30 L52 70 L34 70 Z" fill="url(#g)"/><path d="M36 28 Q64 42 92 28" fill="none" stroke="#FFFFFF" stroke-width="5" stroke-linecap="round"/></svg>`,
  },
  {
    id: "move_wave",
    dir: { x: -0.65, y: 0.72, z: 0.2 },
    energy: 6.9,
    svg: (accent, sec) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${accent}"/><stop offset="100%" stop-color="${sec}"/></linearGradient></defs><circle cx="64" cy="64" r="54" fill="#0B1024" fill-opacity="0.72" stroke="url(#g)" stroke-width="5"/><path d="M24 74 Q44 34 64 64 T104 54" fill="none" stroke="url(#g)" stroke-width="11" stroke-linecap="round"/><circle cx="104" cy="54" r="9" fill="#FFFFFF"/></svg>`,
  },
  {
    id: "move_punch",
    dir: { x: 0.2, y: 0.25, z: 1.0 },
    energy: 8.8,
    svg: (accent, sec) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><defs><radialGradient id="g"><stop offset="0%" stop-color="#FFFFFF"/><stop offset="55%" stop-color="${accent}"/><stop offset="100%" stop-color="${sec}"/></radialGradient></defs><circle cx="64" cy="64" r="54" fill="#0B1024" fill-opacity="0.72" stroke="${accent}" stroke-width="5"/><polygon points="64,18 76,48 108,48 82,68 92,100 64,80 36,100 46,68 20,48 52,48" fill="url(#g)"/></svg>`,
  },
  {
    id: "move_spin",
    dir: { x: 0.75, y: 0.65, z: 0.25 },
    energy: 7.9,
    svg: (accent, sec) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${sec}"/><stop offset="100%" stop-color="${accent}"/></linearGradient></defs><circle cx="64" cy="64" r="54" fill="#0B1024" fill-opacity="0.72" stroke="url(#g)" stroke-width="5"/><path d="M92 52 A32 32 0 1 0 88 86" fill="none" stroke="url(#g)" stroke-width="10" stroke-linecap="round"/><polygon points="96,30 106,62 76,54" fill="#FFFFFF"/></svg>`,
  },
  {
    id: "gold_burst",
    dir: { x: 0.45, y: 0.88, z: 0.2 },
    energy: 10.2,
    svg: () => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><defs><radialGradient id="gold"><stop offset="0%" stop-color="#FFF7CC"/><stop offset="50%" stop-color="#FFD426"/><stop offset="100%" stop-color="#FF8C00"/></radialGradient></defs><circle cx="64" cy="64" r="56" fill="#1F1600" fill-opacity="0.82" stroke="#FFD426" stroke-width="6"/><polygon points="64,14 77,46 112,46 84,67 95,102 64,81 33,102 44,67 16,46 51,46" fill="url(#gold)"/><circle cx="64" cy="64" r="14" fill="#FFFFFF"/></svg>`,
  },
];

function runAsync(cmd, args, timeoutMs = 180000) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`Timeout (${timeoutMs}ms): ${cmd}`));
    }, timeoutMs);

    child.stderr.on("data", (d) => {
      stderr += d.toString();
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(stderr.slice(-400) || `Exit ${code}`));
    });
  });
}

function getVideoDurationMs(videoPath) {
  try {
    const out = execFileSync(
      "ffprobe",
      [
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        videoPath,
      ],
      { encoding: "utf8" }
    ).trim();
    const sec = Number.parseFloat(out);
    if (Number.isFinite(sec) && sec > 5) return Math.round(sec * 1000);
  } catch {
    // fallback
  }
  return 190000;
}

async function processSong(song, rootDir) {
  const songDir = path.join(rootDir, song.slug);
  const pictosDir = path.join(songDir, "pictos");
  fs.mkdirSync(pictosDir, { recursive: true });

  const videoPath = path.join(songDir, "video.mp4");
  const coverPath = path.join(songDir, "cover.jpg");

  if (!fs.existsSync(videoPath) || fs.statSync(videoPath).size < 200000) {
    for (const f of fs.readdirSync(songDir)) {
      if (f.includes(".part") || /\.f\d+\./.test(f)) {
        fs.rmSync(path.join(songDir, f), { force: true });
      }
    }

    let downloaded = false;
    for (const q of song.queries) {
      try {
        console.log(`[yt-dlp] Baixando ${song.slug}: "${q}"...`);
        await runAsync(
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
            path.join(songDir, "video.%(ext)s"),
          ],
          180000
        );

        const ytThumb = path.join(songDir, "video.jpg");
        if (fs.existsSync(ytThumb)) {
          fs.renameSync(ytThumb, coverPath);
        }
        if (fs.existsSync(videoPath) && fs.statSync(videoPath).size > 200000) {
          downloaded = true;
          break;
        }
      } catch (err) {
        console.warn(`[retry] ${song.slug} ("${q}"): ${err.message.split("\n")[0]}`);
      }
    }

    if (!downloaded) {
      console.error(`[FAIL] ${song.slug} não pôde ser baixada.`);
      return false;
    }
  } else {
    console.log(`[cache] ${song.slug} já existe.`);
  }

  if (!fs.existsSync(coverPath) || fs.statSync(coverPath).size < 5000) {
    try {
      await new Promise((res, rej) =>
        execFile(
          "ffmpeg",
          ["-y", "-ss", "22", "-i", videoPath, "-frames:v", "1", "-q:v", "2", coverPath],
          (e) => (e ? rej(e) : res())
        )
      );
    } catch {
      // ok
    }
  }

  const durationMs = getVideoDurationMs(videoPath);

  for (const arch of PICTOGRAM_ARCHETYPES) {
    fs.writeFileSync(
      path.join(pictosDir, `${arch.id}.svg`),
      arch.svg(song.accentColor, song.secondaryColor),
      "utf8"
    );
  }

  fs.writeFileSync(
    path.join(songDir, "songdesc.json"),
    JSON.stringify(
      {
        Title: song.title,
        Artist: song.artist,
        BPM: song.bpm,
        Difficulty: song.difficulty,
        NumCoach: song.coaches,
        DurationMs: durationMs,
        AccentColor: song.accentColor,
        SecondaryColor: song.secondaryColor,
        Year: song.year,
      },
      null,
      2
    ),
    "utf8"
  );

  const msPerTick = 60000 / song.bpm / 24;
  const stepBeats = song.bpm >= 130 ? 4 : 2;
  const stepTicks = stepBeats * 24;
  const totalTicks = Math.floor((durationMs - 2500) / msPerTick);
  const startIntroTicks = Math.round(3500 / msPerTick);
  const goldTargets = [
    Math.round(totalTicks * 0.35),
    Math.round(totalTicks * 0.62),
    Math.round(totalTicks * 0.84),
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
  console.log(`[OK] ${song.slug}: ${(durationMs / 1000).toFixed(1)}s | ${idx} passos`);
  return true;
}

const rootDir = path.join(process.cwd(), "public", "songs");
fs.mkdirSync(rootDir, { recursive: true });

// Pool de 3 downloads simultâneos
const queue = [...SONGS];
let okCount = 0;
const CONCURRENCY = 3;

async function worker() {
  while (queue.length > 0) {
    const next = queue.shift();
    if (!next) break;
    const ok = await processSong(next, rootDir);
    if (ok) okCount += 1;
  }
}

await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
console.log(`Catálogo finalizado: ${okCount}/${SONGS.length} músicas prontas em public/songs/`);
