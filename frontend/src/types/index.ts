export interface FrameFeatures {
  knee_angle_left: number;
  knee_angle_right: number;
  ankle_angle_left: number;
  ankle_angle_right: number;
  speed: number;
  imbalance: number;
  limp_detected: boolean;
  sudden_stop_detected: boolean;
  fall_detected: boolean;
  unstable_knee_detected: boolean;
  shoulder_tilt_detected: boolean;
  shoulder_guarding_detected: boolean;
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
  status: string;
  risk_score: number;
  history: HistoryEntry[];
  features?: FrameFeatures;
  injury_image_url?: string;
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
