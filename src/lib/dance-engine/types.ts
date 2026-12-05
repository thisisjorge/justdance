export type PlayerRole = "webcam" | "mobile" | "spectator";

export type MoveRating = "X" | "OK" | "GOOD" | "SUPER" | "PERFECT";

export type RatingOrGold = MoveRating | "GOLD";

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type Vec2 = [number, number];

export interface PoseTrackFrame {
  t: number;
  ok: number;
  /** Vetores unitários espelhados do vídeo: lu/lf = braço/antebraço esquerdo na tela */
  lu: Vec2;
  lf: Vec2;
  /** ru/rf = braço/antebraço direito na tela */
  ru: Vec2;
  rf: Vec2;
  /** Inclinação do tronco (quadril -> ombros) */
  tt: Vec2;
  /** Velocidades 2D normalizadas pelo tronco do punho esquerdo/direito na tela */
  lv: Vec2;
  rv: Vec2;
  /** Energia combinada instantânea do coach */
  e: number;
  /** Visibilidade [ladoEsquerdoTela, ladoDireitoTela] */
  vis: [number, number];
}

export interface PoseTrackWindow {
  id: string;
  startMs: number;
  endMs: number;
  name: string;
  coachEnergy: number;
  isGold: boolean;
  mobileDir: Vec2;
  mobileTargetEnergy: number;
  mobileMinEnergy: number;
}

export interface PoseTrackData {
  version: number;
  sampleRateHz: number;
  durationMs: number;
  frames: PoseTrackFrame[];
  windows: PoseTrackWindow[];
  goldMoves: Array<{
    id: string;
    startMs: number;
    endMs: number;
    name: string;
  }>;
}

export interface PlayerPoseFrame {
  ts: number;
  valid: boolean;
  lu: Vec2;
  lf: Vec2;
  ru: Vec2;
  rf: Vec2;
  tt: Vec2;
  lv: Vec2;
  rv: Vec2;
  speed: number;
  vis: [number, number];
}

export interface LiveSyncTelemetry {
  similarityPct: number;
  posePct: number;
  dirPct: number;
  isStillBlocked: boolean;
  coachActive: boolean;
  hasPoseTrack: boolean;
}

export interface MotionSample {
  x: number;
  y: number;
  z: number;
  magnitude: number;
  ts: number;
  source: "webcam" | "mobile";
}

export interface MsmEnergySlice {
  timeRatio: number;
  x: number;
  y: number;
  z: number;
  energy: number;
}

export interface MsmSignatureProfile {
  moveName: string;
  moveDurationSec: number;
  directionImpactFactor: number;
  lowThreshold: number;
  highThreshold: number;
  slices: MsmEnergySlice[];
}

export interface UbiArtPictogram {
  id: string;
  timeMs: number;
  durationMs: number;
  name: string;
  isGoldMove?: boolean;
  /** URL para pictograma oficial .png em public/songs/.../pictos/ */
  imageUrl?: string;
}

export interface UbiArtGoldMove {
  id: string;
  startMs: number;
  endMs: number;
  name: string;
  expectedDirection: Vec3;
  minEnergy: number;
}

export interface UbiArtMoveSpaceCurve {
  id: string;
  name: string;
  startMs: number;
  endMs: number;
  expectedDirection: Vec3;
  /** Energia média esperada em m/s² equivalente */
  targetEnergy: number;
  /** Energia mínima para não pontuar X */
  minEnergy: number;
  isGoldMove?: boolean;
  /** Curva binária extraída diretamente do arquivo .msm da UbiArt */
  msmSignature?: MsmSignatureProfile;
}

export interface KaraokeToken {
  text: string;
  startMs: number;
  endMs: number;
}

export interface KaraokeLine {
  id: string;
  startMs: number;
  endMs: number;
  tokens: KaraokeToken[];
}

export interface UbiArtSong {
  id: string;
  folderName: string;
  sourceMode: "ubiart" | "video-direct";
  title: string;
  artist: string;
  bpm: number;
  durationMs: number;
  coachCount: number;
  difficulty: "Fácil" | "Médio" | "Intenso" | "Extremo";
  difficultyLevel?: 1 | 2 | 3 | 4;
  year?: number;
  secret?: boolean;
  secretCode?: string;
  edition?: string;
  accentColor: string;
  secondaryColor?: string;
  coverUrl: string | null;
  videoUrl: string;
  audioUrl: string | null;
  previewAudioUrl: string | null;
  poseTrackUrl?: string | null;
  dtapeUrl?: string | null;
  hasPoseTrack?: boolean;
  /** true apenas quando a pasta possui arquivos UbiArt originais (.dtape.ckd / .ktape.ckd / .msm) */
  hasRealUbiArtTape?: boolean;
  hasMsmData: boolean;
  pictograms: UbiArtPictogram[];
  goldMoves: UbiArtGoldMove[];
  moveSpaceCurves: UbiArtMoveSpaceCurve[];
  lyrics: KaraokeLine[];
}

export interface EvaluationResult {
  moveId: string;
  moveName: string;
  rating: MoveRating;
  points: number;
  goldBonus: number;
  totalAwarded: number;
  isGoldMove: boolean;
  energyRatio: number;
  directionAlignment: number;
  evaluatedAt: number;
}

export interface RoomPlayer {
  id: string;
  userId: string;
  nickname: string;
  role: PlayerRole;
  color: string;
  slotNumber?: number;
  coachIndex?: number;
  caloriesBurned?: number;
  score: number;
  stars: number;
  isMegastar: boolean;
  combo: number;
  perfectCount: number;
  goldMovesHit: number;
  latestRating?: RatingOrGold;
  latestRatingAt?: number;
  mobilePaired?: boolean;
  isHost?: boolean;
}

export type ReactionKey =
  | "airhorn"
  | "applause"
  | "fire"
  | "laugh"
  | "fail"
  | "crown";

export interface ChatMessage {
  id: string;
  playerId: string;
  nickname: string;
  content: string;
  type: "chat" | "reaction" | "system";
  reactionKey?: ReactionKey;
  createdAt: string;
}

export interface LeaderboardEntry {
  id: string;
  song_id: string;
  song_title: string;
  player_nickname: string;
  score: number;
  stars: number;
  is_megastar: boolean;
  perfect_count: number;
  gold_moves_hit: number;
  input_mode: PlayerRole;
  room_code: string | null;
  achieved_at: string;
}

/**
 * Paleta oficial Just Dance P1..P6+:
 * P1 Ciano, P2 Magenta, P3 Verde-Lima, P4 Amarelo, P5 Laranja, P6 Roxo (+ extras para 7+)
 */
export const PLAYER_NEON_COLORS = [
  "#00E5FF", // P1 Ciano
  "#FF2E88", // P2 Magenta
  "#A3FF12", // P3 Verde-Lima
  "#FFD426", // P4 Amarelo
  "#FF7A00", // P5 Laranja
  "#A855F7", // P6 Roxo
  "#FF4D6D", // P7 Coral
  "#38BDF8", // P8 Sky
] as const;

export const RATING_POINTS: Record<MoveRating, number> = {
  X: 0,
  OK: 50,
  GOOD: 100,
  SUPER: 200,
  PERFECT: 300,
};

export const GOLD_MOVE_BONUS = 1000;

/**
 * Paleta oficial Just Dance para selos de feedback:
 * PERFECT (verde neon), SUPER (azul), GOOD (amarelo), OK (roxo), X (vermelho), YEAH! (dourado).
 */
export const OFFICIAL_RATING_STYLE: Record<
  RatingOrGold,
  { label: string; color: string; bg: string }
> = {
  PERFECT: {
    label: "PERFECT",
    color: "#22FF66",
    bg: "rgba(34, 255, 102, 0.16)",
  },
  SUPER: {
    label: "SUPER",
    color: "#00B8FF",
    bg: "rgba(0, 184, 255, 0.16)",
  },
  GOOD: {
    label: "GOOD",
    color: "#FFE600",
    bg: "rgba(255, 230, 0, 0.16)",
  },
  OK: {
    label: "OK",
    color: "#B84DFF",
    bg: "rgba(184, 77, 255, 0.16)",
  },
  X: {
    label: "X",
    color: "#FF3355",
    bg: "rgba(255, 51, 85, 0.16)",
  },
  GOLD: {
    label: "YEAH!",
    color: "#FFD426",
    bg: "rgba(255, 212, 38, 0.22)",
  },
};
