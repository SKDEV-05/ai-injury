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

export interface Player {
  id: string;
  name: string;
  position: string;
  number: number;
  club?: string;
  status: string;
  risk_score: number;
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
