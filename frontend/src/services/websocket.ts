export interface WebSocketMessage {
  type: string;
  players?: unknown[];
  alerts?: unknown[];
  rapports?: unknown[];
  player_id?: string;
  data?: unknown;
  alert?: unknown;
  rapport?: unknown;
  message?: string;
}

class WebSocketService {
  private ws: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private manualDisconnect = false;
  private retryCount = 0;

  connect(
    url: string,
    onMessage: (message: WebSocketMessage) => void,
    onStatusChange: (status: "disconnected" | "connecting" | "connected") => void
  ) {
    this.manualDisconnect = false;
    this.clearReconnect();
    this._open(url, onMessage, onStatusChange);
  }

  private _open(
    url: string,
    onMessage: (message: WebSocketMessage) => void,
    onStatusChange: (status: "disconnected" | "connecting" | "connected") => void
  ) {
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore close error
      }
      this.ws = null;
    }

    onStatusChange("connecting");

    try {
      this.ws = new WebSocket(url);

      this.ws.onopen = () => {
        this.retryCount = 0;
        onStatusChange("connected");
      };

      this.ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          onMessage(data);
        } catch (e) {
          console.error("Failed to parse WebSocket message:", e);
        }
      };

      this.ws.onclose = () => {
        onStatusChange("disconnected");
        if (!this.manualDisconnect) {
          this.scheduleReconnect(url, onMessage, onStatusChange);
        }
      };

      this.ws.onerror = (e) => {
        console.error("WebSocket error:", e);
        onStatusChange("disconnected");
      };
    } catch (err) {
      console.error("WebSocket connection failed:", err);
      onStatusChange("disconnected");
      if (!this.manualDisconnect) {
        this.scheduleReconnect(url, onMessage, onStatusChange);
      }
    }
  }

  private scheduleReconnect(
    url: string,
    onMessage: (message: WebSocketMessage) => void,
    onStatusChange: (status: "disconnected" | "connecting" | "connected") => void
  ) {
    this.clearReconnect();
    const delayMs = Math.min(8000, 1000 * Math.pow(2, this.retryCount));
    this.retryCount = Math.min(this.retryCount + 1, 4);
    this.reconnectTimer = setTimeout(() => {
      if (!this.manualDisconnect) {
        this._open(url, onMessage, onStatusChange);
      }
    }, delayMs);
  }

  private clearReconnect() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  disconnect() {
    this.manualDisconnect = true;
    this.clearReconnect();
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}

const wsInstance = new WebSocketService();
export default wsInstance;
