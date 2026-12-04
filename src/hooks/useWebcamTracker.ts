"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  POSE_LANDMARK_INDEX,
  WebcamAccelerationNormalizer,
  type PoseLandmarkLike,
} from "@/lib/dance-engine/normalizer";
import type { MotionSample, PlayerPoseFrame } from "@/lib/dance-engine/types";

const MEDIAPIPE_WASM_CDN =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304/wasm";
const POSE_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";

export interface UseWebcamTrackerOptions {
  enabled: boolean;
  /** Se já existir um MediaStream (ex.: compartilhado com o LiveKit), evita abrir a câmera duas vezes */
  externalStream?: MediaStream | null;
  /** Elemento <video> opcional para pré-visualização; se omitido, cria um vídeo interno oculto */
  videoElement?: HTMLVideoElement | null;
  /** Canvas opcional para desenhar o esqueleto e o punho direito rastreado */
  overlayCanvas?: HTMLCanvasElement | null;
  /** Cor neon do jogador usada no overlay do esqueleto */
  accentColor?: string;
  /** Callback disparado a cada amostra normalizada (compatível com acelerômetro) */
  onMotionSample?: (sample: MotionSample) => void;
  /** Callback disparado com o esqueleto espelhado normalizado para avaliação real da coreografia */
  onPoseFrame?: (frame: PlayerPoseFrame) => void;
}

export interface UseWebcamTrackerResult {
  isLoading: boolean;
  isTracking: boolean;
  error: string | null;
  fps: number;
  energy: number;
  latestSample: MotionSample | null;
  landmarks: PoseLandmarkLike[] | null;
  stream: MediaStream | null;
  resetNormalizer: () => void;
}

const TORSO_ARM_CONNECTIONS: Array<[number, number]> = [
  [11, 12],
  [11, 23],
  [12, 24],
  [23, 24],
  [12, 14],
  [14, 16],
  [11, 13],
  [13, 15],
];

function drawPoseOverlay(
  canvas: HTMLCanvasElement,
  landmarks: PoseLandmarkLike[],
  accentColor: string,
  energy: number
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const { width, height } = canvas;
  ctx.clearRect(0, 0, width, height);

  // Espelha horizontalmente para combinar com preview estilo espelho
  ctx.save();
  ctx.translate(width, 0);
  ctx.scale(-1, 1);

  ctx.lineWidth = 2.5;
  ctx.strokeStyle = accentColor;
  ctx.shadowColor = accentColor;
  ctx.shadowBlur = 8;

  for (const [startIdx, endIdx] of TORSO_ARM_CONNECTIONS) {
    const a = landmarks[startIdx];
    const b = landmarks[endIdx];
    if (!a || !b) continue;
    if ((a.visibility ?? 1) < 0.25 || (b.visibility ?? 1) < 0.25) continue;

    ctx.beginPath();
    ctx.moveTo(a.x * width, a.y * height);
    ctx.lineTo(b.x * width, b.y * height);
    ctx.stroke();
  }

  // Destaca os punhos rastreados (15 e 16)
  for (const wristIdx of [
    POSE_LANDMARK_INDEX.LEFT_WRIST,
    POSE_LANDMARK_INDEX.RIGHT_WRIST,
  ]) {
    const wrist = landmarks[wristIdx];
    if (wrist && (wrist.visibility ?? 1) >= 0.25) {
      const radius = Math.min(16, 6 + energy * 0.45);
      ctx.beginPath();
      ctx.arc(wrist.x * width, wrist.y * height, radius, 0, Math.PI * 2);
      ctx.fillStyle = "#FFD426";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#FFFFFF";
      ctx.stroke();
    }
  }

  ctx.restore();
}

export function useWebcamTracker({
  enabled,
  externalStream = null,
  videoElement = null,
  overlayCanvas = null,
  accentColor = "#FF2E88",
  onMotionSample,
  onPoseFrame,
}: UseWebcamTrackerOptions): UseWebcamTrackerResult {
  const [isLoading, setIsLoading] = useState(false);
  const [isTracking, setIsTracking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fps, setFps] = useState(0);
  const [energy, setEnergy] = useState(0);
  const [latestSample, setLatestSample] = useState<MotionSample | null>(null);
  const [landmarks, setLandmarks] = useState<PoseLandmarkLike[] | null>(null);
  const [ownedStream, setOwnedStream] = useState<MediaStream | null>(null);

  const normalizerRef = useRef(new WebcamAccelerationNormalizer());
  const onSampleRef = useRef(onMotionSample);
  onSampleRef.current = onMotionSample;
  const onPoseFrameRef = useRef(onPoseFrame);
  onPoseFrameRef.current = onPoseFrame;

  const overlayCanvasRef = useRef(overlayCanvas);
  overlayCanvasRef.current = overlayCanvas;

  const accentRef = useRef(accentColor);
  accentRef.current = accentColor;

  const resetNormalizer = useCallback(() => {
    normalizerRef.current.reset();
  }, []);

  useEffect(() => {
    if (!enabled) {
      setIsLoading(false);
      setIsTracking(false);
      setError(null);
      setLandmarks(null);
      setEnergy(0);
      return;
    }

    let cancelled = false;
    let rafId = 0;
    let localMediaStream: MediaStream | null = null;
    let internalVideo: HTMLVideoElement | null = null;
    let poseLandmarker: {
      detectForVideo: (
        video: HTMLVideoElement,
        timestampMs: number
      ) => { landmarks?: PoseLandmarkLike[][] };
      close: () => void;
    } | null = null;

    normalizerRef.current.reset();

    async function startPipeline() {
      setIsLoading(true);
      setError(null);

      try {
        // 1. Carrega MediaPipe Pose Landmarker 100% client-side em WebAssembly
        const vision = await import("@mediapipe/tasks-vision");
        if (cancelled) return;

        const fileset = await vision.FilesetResolver.forVisionTasks(
          MEDIAPIPE_WASM_CDN
        );
        if (cancelled) return;

        try {
          poseLandmarker = await vision.PoseLandmarker.createFromOptions(
            fileset,
            {
              baseOptions: {
                modelAssetPath: POSE_MODEL_URL,
                delegate: "GPU",
              },
              runningMode: "VIDEO",
              numPoses: 1,
              minPoseDetectionConfidence: 0.45,
              minPosePresenceConfidence: 0.45,
              minTrackingConfidence: 0.45,
            }
          );
        } catch {
          // Fallback automático para CPU caso WebGL/GPU não esteja disponível
          poseLandmarker = await vision.PoseLandmarker.createFromOptions(
            fileset,
            {
              baseOptions: {
                modelAssetPath: POSE_MODEL_URL,
                delegate: "CPU",
              },
              runningMode: "VIDEO",
              numPoses: 1,
            }
          );
        }

        if (cancelled) {
          poseLandmarker?.close();
          return;
        }

        // 2. Obtém stream da webcam (reaproveita externalStream se fornecido)
        let activeStream = externalStream;
        if (!activeStream) {
          if (!navigator.mediaDevices?.getUserMedia) {
            throw new Error(
              "Navegador sem suporte a getUserMedia (verifique HTTPS)."
            );
          }
          localMediaStream = await navigator.mediaDevices.getUserMedia({
            video: {
              width: { ideal: 640 },
              height: { ideal: 480 },
              facingMode: "user",
              frameRate: { ideal: 30, max: 30 },
            },
            audio: false,
          });
          if (cancelled) {
            localMediaStream.getTracks().forEach((t) => t.stop());
            return;
          }
          activeStream = localMediaStream;
          setOwnedStream(localMediaStream);
        }

        // 3. Conecta o stream a um <video> para o MediaPipe ler os frames
        const targetVideo = videoElement ?? document.createElement("video");
        if (!videoElement) {
          internalVideo = targetVideo;
          targetVideo.muted = true;
          targetVideo.playsInline = true;
        }
        if (targetVideo.srcObject !== activeStream) {
          targetVideo.srcObject = activeStream;
        }
        await targetVideo.play();

        if (cancelled) return;
        setIsLoading(false);
        setIsTracking(true);

        let lastVideoTime = -1;
        let lastMonotonicTs = 0;
        let lastInferenceAt = 0;
        let lastUiSyncAt = 0;
        let frameCount = 0;
        let fpsWindowStart = performance.now();

        // Desacopla a inferência do MediaPipe em ~25–28fps (36ms) para poupar CPU/GPU
        // enquanto o <video> e os pictogramas no palco rodam lisos a 60fps.
        const TRACKER_INTERVAL_MS = 36;
        const UI_SYNC_INTERVAL_MS = 125;

        const loop = () => {
          if (cancelled || !poseLandmarker) return;

          const nowPerf = performance.now();
          if (
            nowPerf - lastInferenceAt >= TRACKER_INTERVAL_MS &&
            targetVideo.readyState >= 2 &&
            targetVideo.currentTime !== lastVideoTime
          ) {
            lastInferenceAt = nowPerf;
            lastVideoTime = targetVideo.currentTime;
            // MediaPipe exige timestamps estritamente crescentes
            const safeTs = Math.max(Math.round(nowPerf), lastMonotonicTs + 1);
            lastMonotonicTs = safeTs;

            const detection = poseLandmarker.detectForVideo(targetVideo, safeTs);
            const firstPose = detection.landmarks?.[0] ?? null;

            if (firstPose) {
              const aspect =
                targetVideo.videoWidth > 0 && targetVideo.videoHeight > 0
                  ? targetVideo.videoWidth / targetVideo.videoHeight
                  : 4 / 3;
              const { motionSample, poseFrame } =
                normalizerRef.current.updateFull(firstPose, nowPerf, aspect);
              onPoseFrameRef.current?.(poseFrame);
              if (motionSample) {
                onSampleRef.current?.(motionSample);
              }
              if (nowPerf - lastUiSyncAt >= UI_SYNC_INTERVAL_MS) {
                lastUiSyncAt = nowPerf;
                setLandmarks(firstPose);
                if (motionSample) {
                  setLatestSample(motionSample);
                  setEnergy(poseFrame.speed > 0 ? poseFrame.speed : 0);
                }
              }
              if (overlayCanvasRef.current) {
                drawPoseOverlay(
                  overlayCanvasRef.current,
                  firstPose,
                  accentRef.current,
                  poseFrame.speed
                );
              }
            } else {
              onPoseFrameRef.current?.(
                WebcamAccelerationNormalizer.emptyPoseFrame(nowPerf)
              );
              if (overlayCanvasRef.current) {
                const ctx = overlayCanvasRef.current.getContext("2d");
                ctx?.clearRect(
                  0,
                  0,
                  overlayCanvasRef.current.width,
                  overlayCanvasRef.current.height
                );
              }
            }

            frameCount += 1;
            if (nowPerf - fpsWindowStart >= 1000) {
              setFps(
                Math.round((frameCount * 1000) / (nowPerf - fpsWindowStart))
              );
              frameCount = 0;
              fpsWindowStart = nowPerf;
            }
          }

          rafId = window.requestAnimationFrame(loop);
        };

        rafId = window.requestAnimationFrame(loop);
      } catch (err) {
        if (cancelled) return;
        const message =
          err instanceof Error
            ? err.message
            : "Falha ao inicializar MediaPipe Pose Landmarker.";
        setError(message);
        setIsLoading(false);
        setIsTracking(false);
      }
    }

    void startPipeline();

    return () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      if (poseLandmarker) {
        try {
          poseLandmarker.close();
        } catch {
          // ignore cleanup error
        }
      }
      if (localMediaStream) {
        localMediaStream.getTracks().forEach((t) => t.stop());
        setOwnedStream(null);
      }
      if (internalVideo) {
        internalVideo.srcObject = null;
      }
      setIsTracking(false);
    };
  }, [enabled, externalStream, videoElement]);

  return {
    isLoading,
    isTracking,
    error,
    fps,
    energy,
    latestSample,
    landmarks,
    stream: externalStream ?? ownedStream,
    resetNormalizer,
  };
}
