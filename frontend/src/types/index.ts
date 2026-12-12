export interface FrameFeatures {
  knee_angle_left: number;
  knee_angle_right: number;
  ankle_angle_left: number;
  ankle_angle_right: number;
  speed: number;
  imbalance: number;
  asymmetry_index?: number;
  limp_detected: boolean;
  sudden_stop_detected: boolean;
  fall_detected: boolean;
  unstable_knee_detected: boolean;
  shoulder_tilt_detected: boolean;
  shoulder_guarding_detected: boolean;
}

export interface RiskFactor {
  factor: string;
  points: number;
  category: string;
}

export interface HistoryEntry {
  timestamp: string;
  risk_score: number;
  status: string;
}

export interface VideoMetadata {
  file_name: string;
  original_filename?: string;
  file_path?: string;
  size_mb: number;
  sha256: string;
  width: number;
  height: number;
  resolution: string;
  aspect_ratio: string;
  fps: number;
  total_frames: number;
  duration_s: number;
  duration_formatted: string;
  video_codec: string;
  pixel_format: string;
  bitrate_kbps: number;
  audio_codec: string;
  has_audio: boolean;
  ffmpeg_available: boolean;
  ffmpeg_normalized?: boolean;
}

export interface EvidenceRecord {
  track_id: number;
  bbox: number[];
  body_region: string;
  timestamp_s: number | null;
  supporting_evidence: string[];
  detection_confidence: number;
  pose_confidence: number;
  tracking_confidence: number;
  pose_source: string;
  identity_status: "CONFIRMED" | "ATHLETE_IDENTITY_UNCERTAIN";
}

export interface PhysicsMetrics {
  acceleration_mps2: number;
  deceleration_g: number;
  knee_angular_velocity_dps: number;
  knee_angular_accel_rads2: number;
  impact_power_w: number;
  estimated_knee_torque_nm: number;
  trunk_lean_deg: number;
  fppa_valgus_deg: number;
  robinson_si_pct: number;
  mechanical_strain_index: number;
}

export interface SimilarPlayer {
  id: string;
  name: string;
  club: string;
  position: string;
  jersey_number: number;
  similarity_pct: number;
  shared_factors: string[];
  previous_injuries: string[];
  surgeries: string[];
  repeated_injury_history: boolean;
}

export interface Player {
  id: string;
  name: string;
  position: string;
  number: number;
  club?: string;
  status: string;
  risk_score: number;
  kinematic_risk_score?: number;
  pose_confidence?: number;
  track_id?: number;
  active_tracks?: number;
  evidence?: EvidenceRecord;
  physics?: PhysicsMetrics;
  similar_players?: SimilarPlayer[];
  cohort_recurrence_pct?: number;
  history: HistoryEntry[];
  features?: FrameFeatures;
  medical_matches?: string[];
  risk_breakdown?: RiskFactor[];
  fps?: number;
  latency_ms?: number;
  injury_image_url?: string;
}

export interface PresetScenario {
  id: string;
  label: string;
  source: string;
  player_id: string;
  player_name: string;
  player_number: number;
  player_position: string;
  club: string;
  target_color: string;
  avatar_url?: string;
  tag: string;
  metadata?: VideoMetadata;
}

export interface AlertEntry {
  id: string;
  player_id: string;
  player_name: string;
  risk_score: number;
  status: string;
  timestamp: string;
  description: string;
}

export interface ServerConfig {
  ip: string;
  port: string;
}
