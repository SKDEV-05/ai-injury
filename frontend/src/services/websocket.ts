class WebSocketService {
  private ws: WebSocket | null = null;

  connect(
    url: string,
    onMessage: (message: any) => void,
    onStatusChange: (status: "disconnected" | "connecting" | "connected") => void
  ) {
    this.disconnect();
    onStatusChange("connecting");

    try {
      this.ws = new WebSocket(url);

      this.ws.onopen = () => {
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
      };

      this.ws.onerror = (e) => {
        console.error("WebSocket error:", e);
        onStatusChange("disconnected");
      };
    } catch (err) {
      console.error("WebSocket connection failed:", err);
      onStatusChange("disconnected");
    }
  }

  disconnect() {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}

const wsInstance = new WebSocketService();
export default wsInstance;
