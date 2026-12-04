#!/usr/bin/env python3
"""
Extrai a coreografia real do vídeo (video.mp4) a 10Hz usando MediaPipe PoseLandmarker
e salva `pose_track.json` na pasta da música, sincronizando também `DurationMs` em
`songdesc.json` e os Gold Moves reais em `dtape.json`.

Espaço Geométrico (Espelhamento & Aspect Ratio):
  - Recorta os 22% inferiores do frame (pictos e karaokê) antes da inferência.
  - Corrige proporção: px = lm.x * aspect, py = lm.y.
  - `lu`/`lf` = braço/antebraço do lado ESQUERDO da tela (coach: 12->14->16).
  - `ru`/`rf` = braço/antebraço do lado DIREITO da tela (coach: 11->13->15).
  - `lv`/`rv` = velocidades 2D normalizadas pelo tronco do punho esquerdo/direito na tela.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import sys
from pathlib import Path
from typing import Any

import cv2
import mediapipe as mp
import numpy as np

MODEL_PATH = Path(__file__).resolve().parent / "models" / "pose_landmarker_lite.task"

# Landmarks MediaPipe BlazePose
L_SHOULDER = 11
R_SHOULDER = 12
L_ELBOW = 13
R_ELBOW = 14
L_WRIST = 15
R_WRIST = 16
L_HIP = 23
R_HIP = 24

MIN_VIS_TORSO = 0.25
MIN_VIS_LIMB = 0.30
ACTIVE_ENERGY_THRESHOLD = 0.38
WINDOW_MIN_ENERGY = 0.42


def _vis(lm: Any) -> float:
    v = getattr(lm, "visibility", 1.0)
    return 1.0 if v is None else float(v)


def _unit2(ax: float, ay: float, bx: float, by: float) -> tuple[list[float], float]:
    dx = bx - ax
    dy = by - ay
    length = math.hypot(dx, dy)
    if length < 1e-5:
        return [0.0, 0.0], 0.0
    return [round(dx / length, 3), round(dy / length, 3)], length


def _clamp(val: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, val))


def _angle_diff(v1: list[float], v2: list[float]) -> float:
    n1 = math.hypot(v1[0], v1[1])
    n2 = math.hypot(v2[0], v2[1])
    if n1 < 0.2 or n2 < 0.2:
        return 0.0
    cos_a = _clamp((v1[0] * v2[0] + v1[1] * v2[1]) / (n1 * n2), -1.0, 1.0)
    return math.acos(cos_a)


def _create_landmarker(model_path: Path):
    if not model_path.exists():
        raise FileNotFoundError(
            f"Modelo pose_landmarker_lite.task não encontrado em {model_path}"
        )
    base_options = mp.tasks.BaseOptions(model_asset_path=str(model_path))
    options = mp.tasks.vision.PoseLandmarkerOptions(
        base_options=base_options,
        running_mode=mp.tasks.vision.RunningMode.VIDEO,
        num_poses=2,
        min_pose_detection_confidence=0.35,
        min_pose_presence_confidence=0.35,
        min_tracking_confidence=0.35,
    )
    return mp.tasks.vision.PoseLandmarker.create_from_options(options)


def _pick_central_pose(poses: list[Any]) -> Any | None:
    if not poses:
        return None
    if len(poses) == 1:
        return poses[0]
    best = None
    best_score = -1e9
    for pose in poses:
        if len(pose) <= R_HIP:
            continue
        ls, rs = pose[L_SHOULDER], pose[R_SHOULDER]
        lh, rh = pose[L_HIP], pose[R_HIP]
        cx = (ls.x + rs.x + lh.x + rh.x) * 0.25
        torso_h = abs(((ls.y + rs.y) * 0.5) - ((lh.y + rh.y) * 0.5))
        center_penalty = abs(cx - 0.5)
        score = torso_h * 2.0 - center_penalty
        if score > best_score:
            best_score = score
            best = pose
    return best


def _resolve_window_step_ms(bpm: float) -> int:
    safe_bpm = max(75.0, min(180.0, float(bpm or 122.0)))
    beat_ms = 60000.0 / safe_bpm
    beats = 4 if safe_bpm >= 130 else 3
    step = int(round(beat_ms * beats))
    return int(_clamp(step, 1400, 2000))


def _update_song_metadata(
    song_dir: Path, duration_ms: int, gold_moves: list[dict[str, Any]]
) -> None:
    songdesc_path = song_dir / "songdesc.json"
    bpm = 122.0
    if songdesc_path.exists():
        try:
            desc = json.loads(songdesc_path.read_text(encoding="utf-8"))
            bpm = float(desc.get("BPM") or desc.get("bpm") or 122.0)
            desc["DurationMs"] = duration_ms
            songdesc_path.write_text(
                json.dumps(desc, indent=2, ensure_ascii=False), encoding="utf-8"
            )
        except Exception:
            pass

    dtape_path = song_dir / "dtape.json"
    if dtape_path.exists() and gold_moves:
        try:
            dtape = json.loads(dtape_path.read_text(encoding="utf-8"))
            clips = dtape.get("Clips")
            if isinstance(clips, list):
                ms_per_tick = 60000.0 / max(70.0, min(185.0, bpm)) / 24.0
                # Remove antigos marcadores de Gold Move artificiais
                cleaned_clips = []
                motion_clips = []
                for clip in clips:
                    cls_name = clip.get("__class")
                    if cls_name == "GoldEffectClip":
                        continue
                    if cls_name == "MotionClip":
                        clip["GoldMove"] = 0
                        motion_clips.append(clip)
                    cleaned_clips.append(clip)

                # Mapeia os Gold Moves reais detectados no vídeo
                for gm in gold_moves:
                    gm_center_ms = (gm["startMs"] + gm["endMs"]) * 0.5
                    gm_start_tick = int(round(gm["startMs"] / ms_per_tick))
                    gm_dur_tick = max(
                        24, int(round((gm["endMs"] - gm["startMs"]) / ms_per_tick))
                    )
                    if motion_clips:
                        nearest = min(
                            motion_clips,
                            key=lambda c: abs(
                                ((c.get("StartTime", 0) + c.get("Duration", 0) * 0.5) * ms_per_tick)
                                - gm_center_ms
                            ),
                        )
                        nearest["GoldMove"] = 1
                        nearest["StartTime"] = gm_start_tick
                        nearest["Duration"] = gm_dur_tick

                    cleaned_clips.append(
                        {
                            "__class": "GoldEffectClip",
                            "StartTime": gm_start_tick,
                            "Duration": gm_dur_tick,
                            "EffectType": 1,
                        }
                    )

                cleaned_clips.sort(key=lambda c: c.get("StartTime", 0))
                dtape["Clips"] = cleaned_clips
                dtape_path.write_text(
                    json.dumps(dtape, indent=2, ensure_ascii=False), encoding="utf-8"
                )
        except Exception:
            pass


def extract_pose_track(song_dir: Path) -> dict[str, Any]:
    video_path = song_dir / "video.mp4"
    if not video_path.exists():
        # fallback para .webm caso exista
        webms = sorted(song_dir.glob("*.webm"))
        if webms:
            video_path = webms[0]
        else:
            raise FileNotFoundError(f"Nenhum video.mp4/.webm em {song_dir}")

    bpm = 122.0
    songdesc_path = song_dir / "songdesc.json"
    if songdesc_path.exists():
        try:
            desc = json.loads(songdesc_path.read_text(encoding="utf-8"))
            bpm = float(desc.get("BPM") or desc.get("bpm") or 122.0)
        except Exception:
            pass

    cap = cv2.VideoCapture(str(video_path))
    if not cap.isOpened():
        raise RuntimeError(f"Falha ao abrir vídeo {video_path}")

    fps = float(cap.get(cv2.CAP_PROP_FPS) or 30.0)
    if fps <= 1.0 or fps > 120.0:
        fps = 30.0
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 1280)
    height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 720)

    # Recorta bottom 22% (pictogramas & legendas)
    roi_h = max(64, int(round(height * 0.78)))
    scale = min(1.0, 480.0 / max(1, width))
    infer_w = max(64, int(round(width * scale)))
    infer_h = max(64, int(round(roi_h * scale)))
    aspect = float(infer_w) / float(infer_h)

    landmarker = _create_landmarker(MODEL_PATH)

    sample_interval_ms = 100.0  # 10 Hz
    next_sample_ms = 0.0
    frame_idx = 0
    last_monotonic_ts = -1

    prev_l_pos: tuple[float, float] | None = None
    prev_r_pos: tuple[float, float] | None = None
    prev_vecs: dict[str, list[float]] | None = None
    prev_t_ms: int | None = None

    frames_out: list[dict[str, Any]] = []

    try:
        while True:
            ok_read = cap.grab()
            if not ok_read:
                break

            curr_ms = (frame_idx * 1000.0) / fps
            if curr_ms + 0.5 < next_sample_ms:
                frame_idx += 1
                continue

            ret, bgr = cap.retrieve()
            if not ret or bgr is None:
                frame_idx += 1
                continue

            t_ms = int(round(curr_ms))
            next_sample_ms = curr_ms + sample_interval_ms
            frame_idx += 1

            roi = bgr[:roi_h, :, :]
            if infer_w != width or infer_h != roi_h:
                roi = cv2.resize(roi, (infer_w, infer_h), interpolation=cv2.INTER_AREA)
            rgb = cv2.cvtColor(roi, cv2.COLOR_BGR2RGB)
            mp_img = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)

            safe_ts = max(t_ms, last_monotonic_ts + 1)
            last_monotonic_ts = safe_ts

            result = landmarker.detect_for_video(mp_img, safe_ts)
            pose = _pick_central_pose(result.pose_landmarks)

            if pose is None or len(pose) <= R_HIP:
                prev_l_pos = None
                prev_r_pos = None
                prev_vecs = None
                prev_t_ms = t_ms
                frames_out.append(
                    {
                        "t": t_ms,
                        "ok": 0,
                        "lu": [0.0, 0.0],
                        "lf": [0.0, 0.0],
                        "ru": [0.0, 0.0],
                        "rf": [0.0, 0.0],
                        "tt": [0.0, -1.0],
                        "lv": [0.0, 0.0],
                        "rv": [0.0, 0.0],
                        "e": 0.0,
                        "vis": [0, 0],
                    }
                )
                continue

            ls, rs = pose[L_SHOULDER], pose[R_SHOULDER]
            le, re = pose[L_ELBOW], pose[R_ELBOW]
            lw, rw = pose[L_WRIST], pose[R_WRIST]
            lh, rh = pose[L_HIP], pose[R_HIP]

            torso_ok = (
                _vis(ls) >= MIN_VIS_TORSO
                and _vis(rs) >= MIN_VIS_TORSO
                and (_vis(lh) >= MIN_VIS_TORSO or _vis(rh) >= MIN_VIS_TORSO)
            )
            # No vídeo do coach:
            # Lado esquerdo da tela = R_SHOULDER(12)->R_ELBOW(14)->R_WRIST(16)
            # Lado direito da tela = L_SHOULDER(11)->L_ELBOW(13)->L_WRIST(15)
            vis_screen_l = 1 if (_vis(rs) >= MIN_VIS_LIMB and _vis(re) >= MIN_VIS_LIMB and _vis(rw) >= MIN_VIS_LIMB) else 0
            vis_screen_r = 1 if (_vis(ls) >= MIN_VIS_LIMB and _vis(le) >= MIN_VIS_LIMB and _vis(lw) >= MIN_VIS_LIMB) else 0

            if not torso_ok or (vis_screen_l == 0 and vis_screen_r == 0):
                prev_l_pos = None
                prev_r_pos = None
                prev_vecs = None
                prev_t_ms = t_ms
                frames_out.append(
                    {
                        "t": t_ms,
                        "ok": 0,
                        "lu": [0.0, 0.0],
                        "lf": [0.0, 0.0],
                        "ru": [0.0, 0.0],
                        "rf": [0.0, 0.0],
                        "tt": [0.0, -1.0],
                        "lv": [0.0, 0.0],
                        "rv": [0.0, 0.0],
                        "e": 0.0,
                        "vis": [0, 0],
                    }
                )
                continue

            def pt(lm: Any) -> tuple[float, float]:
                return lm.x * aspect, lm.y

            ls_x, ls_y = pt(ls)
            rs_x, rs_y = pt(rs)
            le_x, le_y = pt(le)
            re_x, re_y = pt(re)
            lw_x, lw_y = pt(lw)
            rw_x, rw_y = pt(rw)
            lh_x, lh_y = pt(lh)
            rh_x, rh_y = pt(rh)

            sc_x = (ls_x + rs_x) * 0.5
            sc_y = (ls_y + rs_y) * 0.5
            hc_x = (lh_x + rh_x) * 0.5
            hc_y = (lh_y + rh_y) * 0.5
            torso_len = max(math.hypot(sc_x - hc_x, sc_y - hc_y), 0.08)

            # Vetores unitários em coordenadas de tela (sem espelho)
            lu, _ = _unit2(rs_x, rs_y, re_x, re_y)
            lf, _ = _unit2(re_x, re_y, rw_x, rw_y)
            ru, _ = _unit2(ls_x, ls_y, le_x, le_y)
            rf, _ = _unit2(le_x, le_y, lw_x, lw_y)
            tt, _ = _unit2(hc_x, hc_y, sc_x, sc_y)

            # Posições dos punhos normalizadas pelo tronco (suavização leve EMA 0.55)
            raw_l_pos = ((rw_x - sc_x) / torso_len, (rw_y - sc_y) / torso_len)
            raw_r_pos = ((lw_x - sc_x) / torso_len, (lw_y - sc_y) / torso_len)

            if prev_l_pos is not None:
                cur_l_pos = (
                    prev_l_pos[0] + 0.55 * (raw_l_pos[0] - prev_l_pos[0]),
                    prev_l_pos[1] + 0.55 * (raw_l_pos[1] - prev_l_pos[1]),
                )
            else:
                cur_l_pos = raw_l_pos

            if prev_r_pos is not None:
                cur_r_pos = (
                    prev_r_pos[0] + 0.55 * (raw_r_pos[0] - prev_r_pos[0]),
                    prev_r_pos[1] + 0.55 * (raw_r_pos[1] - prev_r_pos[1]),
                )
            else:
                cur_r_pos = raw_r_pos

            lv = [0.0, 0.0]
            rv = [0.0, 0.0]
            ang_delta = 0.0

            if prev_t_ms is not None and 20 <= (t_ms - prev_t_ms) <= 350:
                dt_sec = (t_ms - prev_t_ms) / 1000.0
                if prev_l_pos is not None and vis_screen_l:
                    lv = [
                        round(_clamp((cur_l_pos[0] - prev_l_pos[0]) / dt_sec, -14.0, 14.0), 3),
                        round(_clamp((cur_l_pos[1] - prev_l_pos[1]) / dt_sec, -14.0, 14.0), 3),
                    ]
                if prev_r_pos is not None and vis_screen_r:
                    rv = [
                        round(_clamp((cur_r_pos[0] - prev_r_pos[0]) / dt_sec, -14.0, 14.0), 3),
                        round(_clamp((cur_r_pos[1] - prev_r_pos[1]) / dt_sec, -14.0, 14.0), 3),
                    ]
                if prev_vecs is not None:
                    ang_sum = 0.0
                    if vis_screen_l:
                        ang_sum += _angle_diff(lu, prev_vecs["lu"]) + _angle_diff(lf, prev_vecs["lf"])
                    if vis_screen_r:
                        ang_sum += _angle_diff(ru, prev_vecs["ru"]) + _angle_diff(rf, prev_vecs["rf"])
                    ang_delta = ang_sum / dt_sec

            wrist_speed = math.hypot(lv[0], lv[1]) + math.hypot(rv[0], rv[1])
            energy = round(wrist_speed * 0.65 + ang_delta * 0.35, 3)

            prev_l_pos = cur_l_pos if vis_screen_l else None
            prev_r_pos = cur_r_pos if vis_screen_r else None
            prev_vecs = {"lu": lu, "lf": lf, "ru": ru, "rf": rf}
            prev_t_ms = t_ms

            frames_out.append(
                {
                    "t": t_ms,
                    "ok": 1,
                    "lu": lu,
                    "lf": lf,
                    "ru": ru,
                    "rf": rf,
                    "tt": tt,
                    "lv": lv,
                    "rv": rv,
                    "e": energy,
                    "vis": [vis_screen_l, vis_screen_r],
                }
            )
    finally:
        cap.release()
        landmarker.close()

    duration_ms = (
        int(round((total_frames * 1000.0) / fps))
        if total_frames > 0
        else (frames_out[-1]["t"] if frames_out else 0)
    )

    # Filtro morfológico de atividade em 3 frames para evitar cortes por ruído
    n_frames = len(frames_out)
    raw_active = [
        bool(f["ok"] == 1 and f["e"] >= ACTIVE_ENERGY_THRESHOLD) for f in frames_out
    ]
    smooth_active = list(raw_active)
    for i in range(1, n_frames - 1):
        if raw_active[i - 1] and raw_active[i + 1]:
            smooth_active[i] = True
        elif not raw_active[i - 1] and not raw_active[i + 1]:
            smooth_active[i] = False

    # Construção de janelas de avaliação sincronizadas às seções ativas da coreografia
    step_ms = _resolve_window_step_ms(bpm)
    windows: list[dict[str, Any]] = []
    start_cursor = max(1200, next((f["t"] for f, act in zip(frames_out, smooth_active) if act), 1500))
    end_limit = max(start_cursor, duration_ms - 800)

    win_idx = 0
    cursor = start_cursor
    while cursor + 900 <= end_limit:
        win_end = min(end_limit, cursor + step_ms)
        sub = [f for f in frames_out if cursor <= f["t"] <= win_end]
        valid_sub = [f for f in sub if f["ok"] == 1]

        if len(sub) >= 4 and len(valid_sub) >= max(3, int(len(sub) * 0.45)):
            mean_e = sum(f["e"] for f in valid_sub) / len(valid_sub)
            max_e = max(f["e"] for f in valid_sub)

            if mean_e >= WINDOW_MIN_ENERGY:
                # Calcula alvo equivalente de aceleração mobile a partir do punho direito na tela (rv)
                peak_ax = 0.0
                peak_ay = -1.0
                best_acc = 0.0
                for j in range(1, len(valid_sub)):
                    dt_s = (valid_sub[j]["t"] - valid_sub[j - 1]["t"]) / 1000.0
                    if dt_s <= 0.02 or dt_s > 0.35:
                        continue
                    ax = (valid_sub[j]["rv"][0] - valid_sub[j - 1]["rv"][0]) / dt_s
                    ay = (valid_sub[j]["rv"][1] - valid_sub[j - 1]["rv"][1]) / dt_s
                    mag = math.hypot(ax, ay)
                    if mag > best_acc:
                        best_acc = mag
                        peak_ax, peak_ay = ax, ay

                dir_norm = math.hypot(peak_ax, peak_ay)
                if dir_norm > 0.1:
                    mobile_dir = [round(peak_ax / dir_norm, 3), round(peak_ay / dir_norm, 3)]
                else:
                    mobile_dir = [0.25, -0.968]

                mobile_target = round(_clamp(mean_e * 3.2 + max_e * 0.6, 3.2, 13.5), 2)
                mobile_min = round(_clamp(mobile_target * 0.34, 1.5, 4.4), 2)

                # Bônus de elevação dos braços para detectar Gold Moves explosivos
                arms_up = sum(
                    1
                    for f in valid_sub
                    if (f["vis"][0] and f["lu"][1] < -0.25)
                    or (f["vis"][1] and f["ru"][1] < -0.25)
                ) / len(valid_sub)

                windows.append(
                    {
                        "id": f"pw-{win_idx}",
                        "startMs": int(cursor),
                        "endMs": int(win_end),
                        "name": f"Passo {win_idx + 1}",
                        "coachEnergy": round(mean_e, 3),
                        "peakEnergy": round(max_e, 3),
                        "armsUpRatio": round(arms_up, 3),
                        "isGold": False,
                        "mobileDir": mobile_dir,
                        "mobileTargetEnergy": mobile_target,
                        "mobileMinEnergy": mobile_min,
                    }
                )
                win_idx += 1

        cursor += step_ms

    # Seleção automática dos 3..4 Gold Moves mais explosivos espaçados >= 18s
    candidates = [
        w
        for w in windows
        if w["startMs"] >= 12000 and w["endMs"] <= max(15000, duration_ms - 8000)
    ]
    candidates.sort(
        key=lambda w: w["peakEnergy"] * 0.6 + w["coachEnergy"] * 0.4 + w["armsUpRatio"] * 2.2,
        reverse=True,
    )

    selected_gold: list[dict[str, Any]] = []
    for cand in candidates:
        if len(selected_gold) >= 4:
            break
        if all(abs(cand["startMs"] - g["startMs"]) >= 18000 for g in selected_gold):
            selected_gold.append(cand)

    selected_gold.sort(key=lambda g: g["startMs"])
    gold_moves_out: list[dict[str, Any]] = []
    for g_idx, g_win in enumerate(selected_gold, start=1):
        g_win["isGold"] = True
        g_win["name"] = f"Gold Move #{g_idx}"
        g_win["mobileTargetEnergy"] = round(
            _clamp(g_win["mobileTargetEnergy"] * 1.18, 5.5, 14.5), 2
        )
        g_win["mobileMinEnergy"] = round(
            _clamp(g_win["mobileMinEnergy"] * 1.15, 2.2, 5.0), 2
        )
        gold_moves_out.append(
            {
                "id": f"gold-{g_idx}",
                "startMs": g_win["startMs"],
                "endMs": g_win["endMs"],
                "name": f"Gold Move #{g_idx}",
            }
        )

    # Remove campos auxiliares internos antes de serializar
    for w in windows:
        w.pop("peakEnergy", None)
        w.pop("armsUpRatio", None)

    payload = {
        "version": 2,
        "sampleRateHz": 10,
        "durationMs": duration_ms,
        "frames": frames_out,
        "windows": windows,
        "goldMoves": gold_moves_out,
    }

    out_path = song_dir / "pose_track.json"
    out_path.write_text(
        json.dumps(payload, separators=(",", ":"), ensure_ascii=False),
        encoding="utf-8",
    )

    _update_song_metadata(song_dir, duration_ms, gold_moves_out)
    return {
        "song": song_dir.name,
        "durationMs": duration_ms,
        "frames": len(frames_out),
        "validFrames": sum(1 for f in frames_out if f["ok"] == 1),
        "windows": len(windows),
        "goldMoves": len(gold_moves_out),
    }


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Extrai pose_track.json a 10Hz da coreografia real em video.mp4"
    )
    parser.add_argument("song_dir", type=Path, help="Pasta da música (ex: public/songs/rasputin)")
    args = parser.parse_args()

    song_dir = args.song_dir.resolve()
    if not song_dir.is_dir():
        print(json.dumps({"ok": False, "error": f"Pasta não encontrada: {song_dir}"}))
        return 1

    try:
        summary = extract_pose_track(song_dir)
        print(json.dumps({"ok": True, **summary}, ensure_ascii=False))
        return 0
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False))
        return 1


if __name__ == "__main__":
    sys.exit(main())
