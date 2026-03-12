/**
 * Lightweight WebSocket client for Neiron Backend.
 * Implements the neiron-backend gateway protocol (connect, chat.send, etc.).
 */

const NEIRON_SETTINGS_KEY = "neiron.connection.v1";

export interface NeironSettings {
  apiKey: string;
  serverUrl: string;
}

export interface NeironUser {
  name: string;
  email: string;
  plan: string;
}

export interface NeironModel {
  id: string;
  name: string;
  provider: string;
}

export interface NeironCallbacks {
  onConnected: (user: NeironUser, models: NeironModel[]) => void;
  onDisconnected: (reason?: string) => void;
  onError: (error: string) => void;
  onChatStream: (content: string, model: string) => void;
  onChatDone: (content: string, model: string) => void;
  onChatError: (error: string) => void;
}

export class NeironClient {
  private ws: WebSocket | null = null;
  private settings: NeironSettings;
  private callbacks: NeironCallbacks;
  private reconnectTimer: number | null = null;
  private _connected = false;

  constructor(settings: NeironSettings, callbacks: NeironCallbacks) {
    this.settings = settings;
    this.callbacks = callbacks;
  }

  get connected() {
    return this._connected;
  }

  start() {
    this.stop();
    const wsUrl = this.settings.serverUrl
      .replace(/^https:/, "wss:")
      .replace(/^http:/, "ws:")
      .replace(/\/$/, "");

    try {
      this.ws = new WebSocket(`${wsUrl}/v1/gateway`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to open WebSocket";
      this.callbacks.onError(msg);
      return;
    }

    this.ws.addEventListener("open", () => {
      this.ws!.send(
        JSON.stringify({
          type: "connect",
          auth: { apiKey: this.settings.apiKey },
        }),
      );
    });

    this.ws.addEventListener("message", (ev: MessageEvent) => {
      let frame: Record<string, unknown>;
      try {
        frame = JSON.parse(ev.data as string) as Record<string, unknown>;
      } catch {
        return;
      }

      switch (frame.type) {
        case "hello-ok":
          this._connected = true;
          this.callbacks.onConnected(
            frame.user as NeironUser,
            (frame.models ?? []) as NeironModel[],
          );
          break;

        case "hello-fail":
          this._connected = false;
          this.callbacks.onError((frame.error as string) || "Authentication failed");
          this.stop();
          break;

        case "chat.stream":
          this.callbacks.onChatStream(
            (frame.content as string) ?? "",
            (frame.model as string) ?? "",
          );
          break;

        case "chat.done":
          this.callbacks.onChatDone((frame.content as string) ?? "", (frame.model as string) ?? "");
          break;

        case "chat.error":
          this.callbacks.onChatError((frame.error as string) ?? "Unknown error");
          break;

        case "models.response":
          // Could dispatch if needed
          break;

        case "session.created":
          break;

        case "error":
          this.callbacks.onError((frame.error as string) ?? "Unknown error");
          break;
      }
    });

    this.ws.addEventListener("close", () => {
      const wasConnected = this._connected;
      this._connected = false;
      if (wasConnected) {
        this.callbacks.onDisconnected("Connection closed");
      }
    });

    this.ws.addEventListener("error", () => {
      this._connected = false;
      this.callbacks.onError("WebSocket connection error");
    });
  }

  stop() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this._connected = false;
  }

  sendChat(content: string, model?: string) {
    if (!this.ws || !this._connected) {
      this.callbacks.onChatError("Not connected to Neiron");
      return;
    }
    this.ws.send(
      JSON.stringify({
        type: "chat.send",
        content,
        ...(model ? { model } : {}),
      }),
    );
  }

  newSession(model?: string) {
    if (!this.ws || !this._connected) {
      return;
    }
    this.ws.send(
      JSON.stringify({
        type: "session.new",
        ...(model ? { model } : {}),
      }),
    );
  }

  requestModels() {
    if (!this.ws || !this._connected) {
      return;
    }
    this.ws.send(JSON.stringify({ type: "models.list" }));
  }
}

// --- localStorage helpers ---

export function loadNeironSettings(): NeironSettings {
  try {
    const raw = localStorage.getItem(NEIRON_SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        apiKey: typeof parsed.apiKey === "string" ? parsed.apiKey : "",
        serverUrl:
          typeof parsed.serverUrl === "string" && parsed.serverUrl.trim()
            ? parsed.serverUrl.trim()
            : "https://api.neiron.net",
      };
    }
  } catch {
    // ignore
  }
  return { apiKey: "", serverUrl: "https://api.neiron.net" };
}

export function saveNeironSettings(settings: NeironSettings) {
  try {
    localStorage.setItem(NEIRON_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // best-effort
  }
}

export function clearNeironSettings() {
  try {
    localStorage.removeItem(NEIRON_SETTINGS_KEY);
  } catch {
    // best-effort
  }
}
