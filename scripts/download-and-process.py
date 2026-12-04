#!/usr/bin/env python3
"""
Pipeline de download em Alta Qualidade (1080p 60fps / min 720p) + SponsorBlock +
Corte Automático de Intro/Menu/Placar (Auto-Trim visual + áudio) + extração de
coreografia real (`pose_track.json`).

Modos:
  1) Download unitário (usado pela API `/api/songs/download`):
     python scripts/download-and-process.py --mode download --query "..." --slug "..." --title "..." --artist "..." --bpm 124 --difficulty 2 --coaches 1

  2) Reprocessamento do catálogo existente (`public/songs/`):
     python scripts/download-and-process.py --mode reprocess-all --workers 4

Proteção Crítica:
  Músicas com `"secret": true` no `songdesc.json` (bostologia, pra-sempre-marco) NUNCA têm
  seus arquivos de áudio customizados (`audio.mp3`, `preview.mp3`) nem o vídeo base
  rebaixados/sobrescritos; apenas geram `pose_track.json`.
"""

from __future__ import annotations

import argparse
from concurrent.futures import ProcessPoolExecutor, as_completed
import json
import math
import os
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import tempfile
from typing import Any

import cv2
import mediapipe as mp
import numpy as np

SCRIPTS_DIR = Path(__file__).resolve().parent
ROOT_DIR = SCRIPTS_DIR.parent
SONGS_ROOT = ROOT_DIR / "public" / "songs"
MODEL_PATH = SCRIPTS_DIR / "models" / "pose_landmarker_lite.task"

sys.path.insert(0, str(SCRIPTS_DIR))
from extract_video_poses import extract_pose_track  # noqa: E402

PICTO_DEFS = [
    {
        "id": "move_up",
        "dir": {"x": 0.15, "y": 1.0, "z": 0.15},
        "energy": 6.8,
        "svg": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><circle cx="64" cy="64" r="54" fill="#0B1024" fill-opacity="0.72" stroke="#00E5FF" stroke-width="5"/><path d="M64 26 L94 58 L76 58 L76 98 L52 98 L52 58 L34 58 Z" fill="#00E5FF"/></svg>',
    },
    {
        "id": "move_right",
        "dir": {"x": 1.0, "y": 0.2, "z": 0.15},
        "energy": 7.4,
        "svg": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><circle cx="64" cy="64" r="54" fill="#0B1024" fill-opacity="0.72" stroke="#FF2E88" stroke-width="5"/><path d="M102 64 L70 34 L70 52 L28 52 L28 76 L70 76 L70 94 Z" fill="#FF2E88"/></svg>',
    },
    {
        "id": "move_left",
        "dir": {"x": -1.0, "y": 0.2, "z": 0.15},
        "energy": 7.4,
        "svg": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><circle cx="64" cy="64" r="54" fill="#0B1024" fill-opacity="0.72" stroke="#A3FF12" stroke-width="5"/><path d="M26 64 L58 34 L58 52 L100 52 L100 76 L58 76 L58 94 Z" fill="#A3FF12"/></svg>',
    },
    {
        "id": "move_down",
        "dir": {"x": 0.0, "y": -1.0, "z": 0.25},
        "energy": 8.2,
        "svg": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><circle cx="64" cy="64" r="54" fill="#0B1024" fill-opacity="0.72" stroke="#FF7A00" stroke-width="5"/><path d="M64 102 L94 70 L76 70 L76 30 L52 30 L52 70 L34 70 Z" fill="#FF7A00"/></svg>',
    },
    {
        "id": "gold_burst",
        "dir": {"x": 0.45, "y": 0.88, "z": 0.2},
        "energy": 10.2,
        "svg": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><circle cx="64" cy="64" r="56" fill="#1F1600" fill-opacity="0.82" stroke="#FFD426" stroke-width="6"/><polygon points="64,14 77,46 112,46 84,67 95,102 64,81 33,102 44,67 16,46 51,46" fill="#FFD426"/></svg>',
    },
]


def probe_video(video_path: Path) -> dict[str, Any]:
    if not video_path.exists():
        return {"exists": False, "width": 0, "height": 0, "duration": 0.0, "fps": 0.0}
    cmd = [
        "ffprobe",
        "-v",
        "error",
        "-select_streams",
        "v:0",
        "-show_entries",
        "stream=width,height,r_frame_rate:format=duration",
        "-of",
        "json",
        str(video_path),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if proc.returncode != 0:
        return {"exists": True, "width": 0, "height": 0, "duration": 0.0, "fps": 0.0}
    try:
        data = json.loads(proc.stdout)
        stream = (data.get("streams") or [{}])[0]
        fmt = data.get("format") or {}
        width = int(stream.get("width") or 0)
        height = int(stream.get("height") or 0)
        dur = float(fmt.get("duration") or 0.0)
        rfr = str(stream.get("r_frame_rate") or "30/1")
        if "/" in rfr:
            num, den = rfr.split("/", 1)
            fps = float(num) / max(1.0, float(den))
        else:
            fps = float(rfr)
        return {
            "exists": True,
            "width": width,
            "height": height,
            "duration": dur,
            "fps": fps,
        }
    except Exception:
        return {"exists": True, "width": 0, "height": 0, "duration": 0.0, "fps": 0.0}


def _compute_audio_rms_buckets(video_path: Path, bucket_sec: float = 0.5) -> list[float]:
    cmd = [
        "ffmpeg",
        "-v",
        "error",
        "-i",
        str(video_path),
        "-vn",
        "-ac",
        "1",
        "-ar",
        "8000",
        "-f",
        "s16le",
        "pipe:1",
    ]
    proc = subprocess.run(cmd, capture_output=True, check=False)
    raw = proc.stdout
    if not raw or len(raw) < 4000:
        return []
    samples_per_bucket = int(8000 * bucket_sec)
    total_samples = len(raw) // 2
    arr = np.frombuffer(raw[: total_samples * 2], dtype=np.int16).astype(np.float32) / 32768.0
    buckets: list[float] = []
    for i in range(0, len(arr), samples_per_bucket):
        chunk = arr[i : i + samples_per_bucket]
        if len(chunk) < samples_per_bucket // 4:
            continue
        rms = float(np.sqrt(np.mean(chunk * chunk)) + 1e-8)
        db = 20.0 * math.log10(rms)
        buckets.append(db)
    return buckets


def _create_image_landmarker():
    base_options = mp.tasks.BaseOptions(model_asset_path=str(MODEL_PATH))
    options = mp.tasks.vision.PoseLandmarkerOptions(
        base_options=base_options,
        running_mode=mp.tasks.vision.RunningMode.IMAGE,
        num_poses=2,
        min_pose_detection_confidence=0.35,
        min_pose_presence_confidence=0.35,
    )
    return mp.tasks.vision.PoseLandmarker.create_from_options(options)


def _has_central_coach(result: Any) -> bool:
    if not result.pose_landmarks:
        return False
    for pose in result.pose_landmarks:
        if len(pose) <= 24:
            continue
        ls, rs, lh, rh = pose[11], pose[12], pose[23], pose[24]
        vis_ok = (
            (ls.visibility or 0.0) >= 0.25
            and (rs.visibility or 0.0) >= 0.25
            and ((lh.visibility or 0.0) >= 0.20 or (rh.visibility or 0.0) >= 0.20)
        )
        if not vis_ok:
            continue
        cx = (ls.x + rs.x + lh.x + rh.x) * 0.25
        ys = [lm.y for lm in pose[:25] if (lm.visibility or 0.0) >= 0.20]
        if not ys:
            continue
        body_h = max(ys) - min(ys)
        if 0.15 <= cx <= 0.85 and body_h >= 0.25:
            return True
    return False


def detect_trim_bounds(video_path: Path) -> tuple[float, float, float]:
    """
    Detecta (trim_start, trim_end, duration) combinando energia de áudio e presença
    estável de um coach central via MediaPipe Pose (ignorando 22% inferiores).
    """
    info = probe_video(video_path)
    duration = float(info["duration"] or 0.0)
    if duration < 30.0:
        return 0.0, duration, duration

    audio_dbs = _compute_audio_rms_buckets(video_path, bucket_sec=0.5)
    if audio_dbs:
        sorted_dbs = sorted(audio_dbs)
        median_db = sorted_dbs[len(sorted_dbs) // 2]
        active_floor_db = max(median_db - 16.0, -38.0)
    else:
        active_floor_db = -60.0

    def audio_ok(t_sec: float) -> bool:
        if not audio_dbs:
            return True
        idx = int(t_sec / 0.5)
        if idx < 0 or idx >= len(audio_dbs):
            return False
        return audio_dbs[idx] >= active_floor_db

    cap = cv2.VideoCapture(str(video_path))
    if not cap.isOpened():
        return 0.0, duration, duration

    fps = float(cap.get(cv2.CAP_PROP_FPS) or 30.0)
    if fps <= 1.0 or fps > 120.0:
        fps = 30.0

    landmarker = _create_image_landmarker()
    try:
        # 1. Scan sequencial conservador dos primeiros 24s em passos de 0.5s
        scan_start_max = min(24.0, duration * 0.20)
        start_hits: list[tuple[float, bool]] = []
        next_t = 0.0
        frame_idx = 0
        while True:
            if not cap.grab():
                break
            curr_t = frame_idx / fps
            frame_idx += 1
            if curr_t > scan_start_max + 0.1:
                break
            if curr_t + 0.01 < next_t:
                continue

            ret, bgr = cap.retrieve()
            ok_step = False
            if ret and bgr is not None:
                h, w = bgr.shape[:2]
                roi = bgr[: max(64, int(h * 0.78)), :]
                if float(np.mean(roi)) > 10.0:
                    scale = min(1.0, 420.0 / max(1, w))
                    if scale < 1.0:
                        roi = cv2.resize(
                            roi,
                            (max(64, int(w * scale)), max(64, int(roi.shape[0] * scale))),
                            interpolation=cv2.INTER_AREA,
                        )
                    rgb = cv2.cvtColor(roi, cv2.COLOR_BGR2RGB)
                    res = landmarker.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb))
                    ok_step = _has_central_coach(res) and audio_ok(curr_t)
            start_hits.append((next_t, ok_step))
            next_t += 0.5

        trim_start = 0.0
        for i in range(len(start_hits) - 2):
            if start_hits[i][1] and start_hits[i + 1][1] and start_hits[i + 2][1]:
                trim_start = max(0.0, start_hits[i][0] - 0.4)
                break

        # 2. Scan sequencial conservador dos últimos 28s (apenas placar/outro/silêncio final)
        scan_end_min = max(scan_start_max + 20.0, duration - 28.0)
        cap.set(cv2.CAP_PROP_POS_MSEC, scan_end_min * 1000.0)
        end_hits: list[tuple[float, bool]] = []
        next_t = scan_end_min
        local_idx = 0
        while True:
            if not cap.grab():
                break
            curr_t = scan_end_min + (local_idx / fps)
            local_idx += 1
            if curr_t > duration - 0.2:
                break
            if curr_t + 0.01 < next_t:
                continue

            ret, bgr = cap.retrieve()
            ok_step = False
            if ret and bgr is not None:
                h, w = bgr.shape[:2]
                roi = bgr[: max(64, int(h * 0.78)), :]
                if float(np.mean(roi)) > 10.0:
                    scale = min(1.0, 420.0 / max(1, w))
                    if scale < 1.0:
                        roi = cv2.resize(
                            roi,
                            (max(64, int(w * scale)), max(64, int(roi.shape[0] * scale))),
                            interpolation=cv2.INTER_AREA,
                        )
                    rgb = cv2.cvtColor(roi, cv2.COLOR_BGR2RGB)
                    res = landmarker.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb))
                    ok_step = _has_central_coach(res) and audio_ok(curr_t)
            end_hits.append((next_t, ok_step))
            next_t += 0.5

        trim_end = duration
        for i in range(len(end_hits) - 1, 1, -1):
            if end_hits[i][1] and end_hits[i - 1][1] and end_hits[i - 2][1]:
                trim_end = min(duration, end_hits[i][0] + 0.6)
                break

        return trim_start, trim_end, duration
    finally:
        cap.release()
        landmarker.close()


def auto_trim_video(video_path: Path) -> dict[str, Any]:
    trim_start, trim_end, orig_duration = detect_trim_bounds(video_path)
    # Modo conservador: limita cortes a no máximo 22s no início e 28s no fim, sem cortar nada do meio
    trim_start = min(trim_start, 22.0)
    trim_end = max(trim_end, orig_duration - 28.0)
    kept = trim_end - trim_start
    needs_trim = (
        (trim_start >= 2.0 or (orig_duration - trim_end) >= 2.5)
        and kept >= max(90.0, orig_duration * 0.65)
    )

    if not needs_trim:
        return {
            "trimmed": False,
            "trimStart": 0.0,
            "trimEnd": round(orig_duration, 2),
            "origDuration": round(orig_duration, 2),
            "finalDuration": round(orig_duration, 2),
        }

    tmp_out = video_path.with_name(f".trim_{os.getpid()}.mp4")
    cmd = [
        "ffmpeg",
        "-y",
        "-v",
        "error",
        "-ss",
        f"{trim_start:.3f}",
        "-to",
        f"{trim_end:.3f}",
        "-i",
        str(video_path),
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "21",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-movflags",
        "+faststart",
        str(tmp_out),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if proc.returncode != 0 or not tmp_out.exists() or tmp_out.stat().st_size < 100_000:
        if tmp_out.exists():
            tmp_out.unlink(missing_ok=True)
        return {
            "trimmed": False,
            "trimStart": 0.0,
            "trimEnd": round(orig_duration, 2),
            "origDuration": round(orig_duration, 2),
            "finalDuration": round(orig_duration, 2),
            "trimError": proc.stderr[-250:],
        }

    new_info = probe_video(tmp_out)
    if float(new_info["duration"] or 0.0) < 60.0:
        tmp_out.unlink(missing_ok=True)
        return {
            "trimmed": False,
            "trimStart": 0.0,
            "trimEnd": round(orig_duration, 2),
            "origDuration": round(orig_duration, 2),
            "finalDuration": round(orig_duration, 2),
        }

    shutil.move(str(tmp_out), str(video_path))
    return {
        "trimmed": True,
        "trimStart": round(trim_start, 2),
        "trimEnd": round(trim_end, 2),
        "origDuration": round(orig_duration, 2),
        "finalDuration": round(float(new_info["duration"]), 2),
    }


def download_hd_video(
    search_terms: list[str], target_video: Path, target_cover: Path
) -> dict[str, Any]:
    """Baixa vídeo em 1080p 60fps (fallback mínimo 720p H.264/MP4, 100-360s, horizontal)."""
    format_spec = (
        "bestvideo[height<=1080][height>=720][fps>=50][vcodec^=avc1]+bestaudio[ext=m4a]/"
        "bestvideo[height<=1080][height>=720][vcodec^=avc1]+bestaudio[ext=m4a]/"
        "best[height<=1080][height>=720][ext=mp4]/"
        "bestvideo[height<=1080][height>=720]+bestaudio"
    )

    node_path = shutil.which("node") or r"C:\Program Files\nodejs\node.exe"
    js_runtime_arg = f"node:{node_path}" if Path(node_path).exists() else "node"

    last_err = ""
    with tempfile.TemporaryDirectory(prefix="jd_dl_") as tmp_dir_str:
        tmp_dir = Path(tmp_dir_str)
        out_tpl = str(tmp_dir / "raw.%(ext)s")

        for term in search_terms:
            # Limpa tentativas anteriores no temp dir
            for p in tmp_dir.iterdir():
                p.unlink(missing_ok=True)

            cmd = [
                "yt-dlp",
                f"ytsearch5:{term}",
                "--js-runtimes",
                js_runtime_arg,
                "--remote-components",
                "ejs:github",
                "-f",
                format_spec,
                "--merge-output-format",
                "mp4",
                "--match-filter",
                "!is_live & original_url!*=/shorts/ & duration >= 100 & duration <= 360 & title!*~=cover & title!*~=reaction & title!*~=react & title!*~=split & title!*~=tutorial & title!*~=lyric",
                "--sponsorblock-remove",
                "intro,outro,selfpromo,interaction",
                "--max-downloads",
                "1",
                "--no-playlist",
                "--retries",
                "4",
                "--write-thumbnail",
                "--convert-thumbnails",
                "jpg",
                "-o",
                out_tpl,
            ]
            proc = subprocess.run(cmd, capture_output=True, text=True, check=False)

            downloaded_mp4 = tmp_dir / "raw.mp4"
            if not downloaded_mp4.exists():
                mp4s = [p for p in tmp_dir.glob("*.mp4") if p.stat().st_size > 200_000]
                if mp4s:
                    downloaded_mp4 = mp4s[0]

            # Nota: yt-dlp retorna código 101 após --max-downloads 1 bem-sucedido
            if downloaded_mp4.exists() and downloaded_mp4.stat().st_size > 200_000:
                info = probe_video(downloaded_mp4)
                if (
                    info["width"] > info["height"]
                    and info["height"] >= 720
                    and info["duration"] >= 95.0
                ):
                    shutil.move(str(downloaded_mp4), str(target_video))
                    thumb = tmp_dir / "raw.jpg"
                    if not thumb.exists():
                        jpgs = list(tmp_dir.glob("*.jpg"))
                        if jpgs:
                            thumb = jpgs[0]
                    if thumb.exists() and not target_cover.exists():
                        shutil.move(str(thumb), str(target_cover))
                    return info

            last_err = (proc.stderr or proc.stdout or "Sem correspondência HD").strip()[-350:]

    raise RuntimeError(f"Não foi possível baixar vídeo >= 720p (100-360s): {last_err}")


def download_exact_url(
    url: str, target_video: Path, target_cover: Path
) -> dict[str, Any]:
    """Baixa exatamente a URL do YouTube informada em 1080p/720p H.264/MP4."""
    format_spec = (
        "bestvideo[height<=1080][height>=720][fps>=50][vcodec^=avc1]+bestaudio[ext=m4a]/"
        "bestvideo[height<=1080][height>=720][vcodec^=avc1]+bestaudio[ext=m4a]/"
        "best[height<=1080][height>=720][ext=mp4]/"
        "bestvideo[height<=1080][height>=720]+bestaudio/"
        "best[ext=mp4]/best"
    )
    node_path = shutil.which("node") or r"C:\Program Files\nodejs\node.exe"
    js_runtime_arg = f"node:{node_path}" if Path(node_path).exists() else "node"

    with tempfile.TemporaryDirectory(prefix="jd_url_") as tmp_dir_str:
        tmp_dir = Path(tmp_dir_str)
        out_tpl = str(tmp_dir / "raw.%(ext)s")
        cmd = [
            "yt-dlp",
            url,
            "--js-runtimes",
            js_runtime_arg,
            "--remote-components",
            "ejs:github",
            "-f",
            format_spec,
            "--merge-output-format",
            "mp4",
            "--no-playlist",
            "--retries",
            "4",
            "--write-thumbnail",
            "--convert-thumbnails",
            "jpg",
            "-o",
            out_tpl,
        ]
        proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
        downloaded_mp4 = tmp_dir / "raw.mp4"
        if not downloaded_mp4.exists():
            mp4s = [p for p in tmp_dir.glob("*.mp4") if p.stat().st_size > 200_000]
            if mp4s:
                downloaded_mp4 = mp4s[0]

        if not downloaded_mp4.exists() or downloaded_mp4.stat().st_size < 200_000:
            err = (proc.stderr or proc.stdout or "Falha ao baixar URL").strip()[-350:]
            raise RuntimeError(f"Erro ao baixar URL do YouTube: {err}")

        info = probe_video(downloaded_mp4)
        shutil.move(str(downloaded_mp4), str(target_video))

        thumb = tmp_dir / "raw.jpg"
        if not thumb.exists():
            jpgs = list(tmp_dir.glob("*.jpg"))
            if jpgs:
                thumb = jpgs[0]
        if thumb.exists():
            shutil.move(str(thumb), str(target_cover))
        return info


def replace_video_for_song(
    slug: str, url: str = "", query: str = ""
) -> dict[str, Any]:
    """
    Substitui o vídeo de uma música existente por uma URL exata do YouTube (ou busca HD estrita).
    Se a música for secreta (`secret: true` com `audio.mp3`), preserva 100% do áudio do SoundCloud
    sem vazar nada do áudio original do YouTube.
    """
    song_dir = (SONGS_ROOT / slug).resolve()
    if not song_dir.is_dir():
        raise FileNotFoundError(f"Pasta da música não encontrada: {slug}")

    songdesc_path = song_dir / "songdesc.json"
    desc: dict[str, Any] = {}
    if songdesc_path.exists():
        try:
            desc = json.loads(songdesc_path.read_text(encoding="utf-8"))
        except Exception:
            desc = {}

    is_secret = bool(desc.get("secret") is True)
    audio_path = song_dir / "audio.mp3"
    video_path = song_dir / "video.mp4"
    cover_path = song_dir / "cover.jpg"

    tmp_vid = song_dir / f".replace_{os.getpid()}.mp4"
    tmp_cov = song_dir / f".replace_{os.getpid()}.jpg"

    try:
        if url.strip():
            download_exact_url(url.strip(), tmp_vid, tmp_cov)
        elif query.strip():
            download_hd_video([query.strip()], tmp_vid, tmp_cov)
        else:
            raise ValueError("Informe --url ou --query para substituir o vídeo.")

        trim_info = auto_trim_video(tmp_vid)

        secret_audio_preserved = False
        if is_secret and audio_path.exists():
            # Troca 100% limpa: vídeo novo (-map 0:v:0) + áudio exclusivo do SoundCloud (-map 1:a:0)
            audio_info = probe_video(audio_path)
            # ffprobe para áudio puro
            dur_proc = subprocess.run(
                [
                    "ffprobe",
                    "-v",
                    "error",
                    "-show_entries",
                    "format=duration",
                    "-of",
                    "default=noprint_wrappers=1:nokey=1",
                    str(audio_path),
                ],
                capture_output=True,
                text=True,
                check=False,
            )
            audio_dur = float((dur_proc.stdout or "0").strip() or 0.0)
            if audio_dur < 10.0:
                audio_dur = float(probe_video(tmp_vid)["duration"] or 180.0)

            remux_out = song_dir / f".remux_{os.getpid()}.mp4"
            cmd = [
                "ffmpeg",
                "-y",
                "-v",
                "error",
                "-stream_loop",
                "-1",
                "-i",
                str(tmp_vid),
                "-i",
                str(audio_path),
                "-map",
                "0:v:0",
                "-map",
                "1:a:0",
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-crf",
                "21",
                "-pix_fmt",
                "yuv420p",
                "-c:a",
                "aac",
                "-b:a",
                "192k",
                "-t",
                f"{audio_dur:.3f}",
                "-movflags",
                "+faststart",
                str(remux_out),
            ]
            proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
            if proc.returncode != 0 or not remux_out.exists():
                raise RuntimeError(f"Falha ao aplicar áudio do SoundCloud: {proc.stderr[-300:]}")
            shutil.move(str(remux_out), str(video_path))
            secret_audio_preserved = True
            # Preserva capa original do SoundCloud se existir
            if not cover_path.exists() and tmp_cov.exists():
                shutil.move(str(tmp_cov), str(cover_path))
        else:
            shutil.move(str(tmp_vid), str(video_path))
            if tmp_cov.exists():
                shutil.move(str(tmp_cov), str(cover_path))
            else:
                subprocess.run(
                    [
                        "ffmpeg",
                        "-y",
                        "-v",
                        "error",
                        "-ss",
                        "20",
                        "-i",
                        str(video_path),
                        "-frames:v",
                        "1",
                        "-q:v",
                        "2",
                        str(cover_path),
                    ],
                    check=False,
                )

        final_info = probe_video(video_path)
        duration_ms = int(round((final_info["duration"] or 180.0) * 1000.0))
        desc["DurationMs"] = duration_ms
        desc["autoTrimmed"] = True
        songdesc_path.write_text(
            json.dumps(desc, indent=2, ensure_ascii=False), encoding="utf-8"
        )

        pose_info = extract_pose_track(song_dir)
        return {
            "ok": True,
            "slug": slug,
            "width": final_info["width"],
            "height": final_info["height"],
            "fps": round(float(final_info["fps"] or 0.0), 1),
            "durationMs": pose_info["durationMs"],
            "trimmed": trim_info.get("trimmed", False),
            "windows": pose_info["windows"],
            "goldMoves": pose_info["goldMoves"],
            "secretAudioPreserved": secret_audio_preserved,
        }
    finally:
        tmp_vid.unlink(missing_ok=True)
        tmp_cov.unlink(missing_ok=True)


def ensure_cover_and_tapes(
    song_dir: Path, title: str, artist: str, bpm: int, difficulty: int, coaches: int, duration_ms: int
) -> None:
    pictos_dir = song_dir / "pictos"
    pictos_dir.mkdir(parents=True, exist_ok=True)
    for p in PICTO_DEFS:
        picto_file = pictos_dir / f"{p['id']}.svg"
        if not picto_file.exists():
            picto_file.write_text(p["svg"], encoding="utf-8")

    cover_path = song_dir / "cover.jpg"
    video_path = song_dir / "video.mp4"
    if not cover_path.exists() and video_path.exists():
        subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-v",
                "error",
                "-ss",
                "20",
                "-i",
                str(video_path),
                "-frames:v",
                "1",
                "-q:v",
                "2",
                str(cover_path),
            ],
            check=False,
        )

    songdesc_path = song_dir / "songdesc.json"
    desc: dict[str, Any] = {}
    if songdesc_path.exists():
        try:
            desc = json.loads(songdesc_path.read_text(encoding="utf-8"))
        except Exception:
            desc = {}

    desc.setdefault("Title", title)
    desc.setdefault("Artist", artist)
    desc.setdefault("BPM", bpm)
    desc.setdefault("Difficulty", difficulty)
    desc.setdefault("NumCoach", coaches)
    desc["DurationMs"] = duration_ms
    desc.setdefault("AccentColor", "#FF1E8A")
    desc.setdefault("SecondaryColor", "#00E5FF")
    desc.setdefault("Year", 2024)
    desc["autoTrimmed"] = True
    songdesc_path.write_text(
        json.dumps(desc, indent=2, ensure_ascii=False), encoding="utf-8"
    )

    dtape_path = song_dir / "dtape.json"
    if not dtape_path.exists():
        ms_per_tick = 60000.0 / max(70, min(185, bpm)) / 24.0
        step_ticks = (4 if bpm >= 130 else 2) * 24
        total_ticks = max(200, int((duration_ms - 2500) / ms_per_tick))
        start_ticks = int(round(3500 / ms_per_tick))
        clips: list[dict[str, Any]] = []
        idx = 0
        t = start_ticks
        while t + step_ticks < total_ticks:
            arch = PICTO_DEFS[idx % (len(PICTO_DEFS) - 1)]
            clips.append(
                {
                    "__class": "PictogramClip",
                    "StartTime": t,
                    "Duration": int(round(step_ticks * 0.85)),
                    "PictoPath": f"pictos/{arch['id']}.svg",
                }
            )
            clips.append(
                {
                    "__class": "MotionClip",
                    "StartTime": max(0, t - 6),
                    "Duration": int(round(step_ticks * 0.78)),
                    "ClassifierPath": f"{arch['id']}.msm",
                    "GoldMove": 0,
                    "CoachId": 0,
                    "ExpectedDirection": arch["dir"],
                    "TargetEnergy": arch["energy"],
                }
            )
            t += step_ticks
            idx += 1
        dtape_path.write_text(
            json.dumps({"Clips": clips}, indent=2, ensure_ascii=False), encoding="utf-8"
        )


def process_single_download(args: argparse.Namespace) -> dict[str, Any]:
    song_dir = (SONGS_ROOT / args.slug).resolve()
    song_dir.mkdir(parents=True, exist_ok=True)
    video_path = song_dir / "video.mp4"
    cover_path = song_dir / "cover.jpg"

    base_term = args.query.strip()
    if "just dance" not in base_term.lower():
        base_term = f"Just Dance {base_term}"
    search_terms = [
        f"{base_term} gameplay 1080p 60fps"
        if "1080p" not in base_term.lower()
        else base_term,
        f"Just Dance {args.title} {args.artist} full gameplay HD",
    ]

    info = download_hd_video(search_terms, video_path, cover_path)
    trim_info = auto_trim_video(video_path)
    final_info = probe_video(video_path)
    duration_ms = int(round((final_info["duration"] or 180.0) * 1000.0))

    ensure_cover_and_tapes(
        song_dir,
        args.title,
        args.artist,
        args.bpm,
        args.difficulty,
        args.coaches,
        duration_ms,
    )
    pose_info = extract_pose_track(song_dir)

    return {
        "ok": True,
        "slug": args.slug,
        "title": args.title,
        "durationMs": pose_info["durationMs"],
        "width": final_info["width"],
        "height": final_info["height"],
        "fps": round(float(final_info["fps"] or 0.0), 1),
        "trimmed": trim_info["trimmed"],
        "trimStart": trim_info["trimStart"],
        "trimEnd": trim_info["trimEnd"],
        "windows": pose_info["windows"],
        "goldMoves": pose_info["goldMoves"],
    }


def _reprocess_one_song(song_dir: Path) -> dict[str, Any]:
    slug = song_dir.name
    songdesc_path = song_dir / "songdesc.json"
    desc: dict[str, Any] = {}
    if songdesc_path.exists():
        try:
            desc = json.loads(songdesc_path.read_text(encoding="utf-8"))
        except Exception:
            desc = {}

    title = str(desc.get("Title") or desc.get("title") or slug.replace("-", " ").title())
    artist = str(desc.get("Artist") or desc.get("artist") or "")
    bpm = int(desc.get("BPM") or desc.get("bpm") or 122)
    difficulty = int(desc.get("Difficulty") or 2)
    coaches = int(desc.get("NumCoach") or 1)
    is_secret = bool(desc.get("secret") is True)

    video_path = song_dir / "video.mp4"
    cover_path = song_dir / "cover.jpg"

    # Proteção absoluta das músicas secretas (áudio SoundCloud customizado)
    if is_secret:
        pose_info = extract_pose_track(song_dir)
        info = probe_video(video_path)
        return {
            "slug": slug,
            "action": "secret-pose-only",
            "width": info["width"],
            "height": info["height"],
            "durationSec": round(info["duration"], 1),
            **pose_info,
        }

    info = probe_video(video_path)
    # Pula músicas já processadas com sucesso em execuções anteriores
    if (
        info["exists"]
        and info["width"] > info["height"]
        and info["height"] >= 720
        and info["duration"] >= 100.0
        and desc.get("autoTrimmed") is True
        and (song_dir / "pose_track.json").exists()
    ):
        return {
            "slug": slug,
            "action": "cached",
            "trimmed": False,
            "width": info["width"],
            "height": info["height"],
            "fps": round(float(info["fps"] or 0.0), 1),
            "durationSec": round(info["duration"], 1),
            "windows": 0,
            "goldMoves": 0,
        }

    need_redownload = (
        not info["exists"] or info["height"] < 720 or info["duration"] < 100.0
    )

    action = "pose-only"
    trim_info: dict[str, Any] = {"trimmed": False}

    if need_redownload:
        action = f"redownload({info['height']}p/{info['duration']:.0f}s)"
        search_terms = [
            f"Just Dance {title} {artist} gameplay 1080p 60fps".strip(),
            f"Just Dance {title} {artist} full gameplay HD".strip(),
            f"Just Dance {title} gameplay".strip(),
        ]
        # Remove vídeo antigo de baixa qualidade apenas após baixar o novo com segurança
        tmp_new = song_dir / ".redownload.mp4"
        tmp_cover = song_dir / ".redownload.jpg"
        download_hd_video(search_terms, tmp_new, tmp_cover)
        shutil.move(str(tmp_new), str(video_path))
        if tmp_cover.exists():
            shutil.move(str(tmp_cover), str(cover_path))
        trim_info = auto_trim_video(video_path)
    elif not desc.get("autoTrimmed"):
        action = "auto-trim"
        trim_info = auto_trim_video(video_path)

    final_info = probe_video(video_path)
    duration_ms = int(round((final_info["duration"] or 180.0) * 1000.0))
    ensure_cover_and_tapes(song_dir, title, artist, bpm, difficulty, coaches, duration_ms)
    pose_info = extract_pose_track(song_dir)

    return {
        "slug": slug,
        "action": action,
        "trimmed": trim_info.get("trimmed", False),
        "width": final_info["width"],
        "height": final_info["height"],
        "fps": round(float(final_info["fps"] or 0.0), 1),
        "durationSec": round(final_info["duration"], 1),
        "windows": pose_info["windows"],
        "goldMoves": pose_info["goldMoves"],
    }


def reprocess_all(workers: int) -> int:
    if not SONGS_ROOT.is_dir():
        print(json.dumps({"ok": False, "error": f"Pasta não encontrada: {SONGS_ROOT}"}))
        return 1

    folders = sorted(
        [p for p in SONGS_ROOT.iterdir() if p.is_dir()],
        key=lambda p: p.name.lower(),
    )

    results: list[dict[str, Any]] = []
    errors: list[dict[str, Any]] = []

    with ProcessPoolExecutor(max_workers=max(1, workers)) as pool:
        future_map = {pool.submit(_reprocess_one_song, folder): folder.name for folder in folders}
        for fut in as_completed(future_map):
            slug = future_map[fut]
            try:
                res = fut.result()
                results.append(res)
                print(f"[OK] {slug}: {res['action']} -> {res['width']}x{res['height']} ({res['durationSec']}s, trimmed={res.get('trimmed', False)}, windows={res['windows']})", flush=True)
            except Exception as exc:
                errors.append({"slug": slug, "error": str(exc)})
                print(f"[ERR] {slug}: {exc}", file=sys.stderr, flush=True)

    results.sort(key=lambda r: r["slug"])
    print(
        json.dumps(
            {
                "ok": len(errors) == 0,
                "processed": len(results),
                "errors": errors,
                "songs": results,
            },
            ensure_ascii=False,
        )
    )
    return 0 if not errors else 1


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Download HD (1080p60/720p) + Auto-Trim + Extração de pose_track.json"
    )
    parser.add_argument(
        "--mode",
        choices=["download", "reprocess-all", "replace-video"],
        required=True,
    )
    parser.add_argument("--query", default="")
    parser.add_argument("--url", default="")
    parser.add_argument("--slug", default="")
    parser.add_argument("--title", default="")
    parser.add_argument("--artist", default="Just Dance+")
    parser.add_argument("--bpm", type=int, default=124)
    parser.add_argument("--difficulty", type=int, default=2)
    parser.add_argument("--coaches", type=int, default=1)
    parser.add_argument("--workers", type=int, default=4)
    args = parser.parse_args()

    try:
        if args.mode == "download":
            if not args.slug or not args.query:
                raise ValueError("--slug e --query são obrigatórios em --mode download")
            res = process_single_download(args)
            print(json.dumps(res, ensure_ascii=False))
            return 0
        elif args.mode == "replace-video":
            if not args.slug or (not args.url and not args.query):
                raise ValueError("--slug e (--url ou --query) são obrigatórios em --mode replace-video")
            res = replace_video_for_song(args.slug, url=args.url, query=args.query)
            print(json.dumps(res, ensure_ascii=False))
            return 0
        else:
            return reprocess_all(args.workers)
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False))
        return 1


if __name__ == "__main__":
    sys.exit(main())
