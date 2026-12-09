import mqtt, { MqttClient } from 'mqtt';
import { SettingsUpdateRequest, TelemetryPayload } from '../types/telemetry';
import { normalizeTelemetryPayload } from '../utils/format';

export interface MqttHandlers {
  onStatus: (status: 'connecting' | 'connected' | 'disconnected' | 'error', detail?: string) => void;
  onTelemetry: (payload: TelemetryPayload) => void;
}

function normalizeMqttWsUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^wss?:\/\//i.test(trimmed)) return trimmed;
  if (/^mqtts?:\/\//i.test(trimmed)) {
    return trimmed.replace(/^mqtts?:\/\//i, 'wss://');
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed.replace(/^https?:\/\//i, 'wss://');
  }
  return `wss://${trimmed}`;
}

export class WattMqttClient {
  private client: MqttClient | null = null;
  private deviceId = 'wattmeter-pzem-01';

  connect(
    wsUrl: string,
    deviceId: string,
    username: string,
    password: string,
    handlers: MqttHandlers
  ): void {
    this.disconnect();
    this.deviceId = deviceId.trim() || 'wattmeter-pzem-01';
    const safeUrl = normalizeMqttWsUrl(wsUrl);
    if (!safeUrl) {
      handlers.onStatus('disconnected', 'Private MQTT broker belum dikonfigurasi.');
      return;
    }
    const telemetryTopic = `smartmeter/${this.deviceId}/telemetry`;

    handlers.onStatus('connecting', `Connecting to ${safeUrl}`);

    let client: MqttClient;
    try {
      client = mqtt.connect(safeUrl, {
        clientId: `watt-web-${Math.random().toString(16).slice(2, 8)}`,
        clean: true,
        reconnectPeriod: 5000,
        connectTimeout: 10000,
        username: username.trim() || undefined,
        password: password || undefined,
      });
    } catch (err) {
      handlers.onStatus(
        'error',
        err instanceof Error ? err.message : 'Invalid MQTT WebSocket URL'
      );
      return;
    }

    client.on('connect', () => {
      handlers.onStatus('connected', `Subscribed to ${telemetryTopic}`);
      client.subscribe(telemetryTopic, { qos: 0 }, (err) => {
        if (err) {
          handlers.onStatus('error', `Subscribe error: ${err.message}`);
        }
      });
    });

    client.on('message', (topic, message) => {
      if (topic !== telemetryTopic) return;
      try {
        const parsedJson: unknown = JSON.parse(message.toString());
        const normalized = normalizeTelemetryPayload(parsedJson);
        if (normalized) {
          handlers.onTelemetry(normalized);
        }
      } catch {
        // Ignore malformed JSON payloads
      }
    });

    client.on('reconnect', () => {
      handlers.onStatus('connecting', 'Reconnecting to MQTT broker...');
    });

    client.on('close', () => {
      handlers.onStatus('disconnected', 'MQTT connection closed');
    });

    client.on('error', (err) => {
      handlers.onStatus('error', err.message || 'MQTT client error');
    });

    this.client = client;
  }

  publishCommand(command: Record<string, unknown>): boolean {
    if (!this.client || !this.client.connected) return false;
    const cmdTopic = `smartmeter/${this.deviceId}/command`;
    this.client.publish(cmdTopic, JSON.stringify(command), { qos: 0 });
    return true;
  }

  publishResetKwh(): boolean {
    return this.publishCommand({ action: 'reset_kwh' });
  }

  publishSettingsUpdate(settings: SettingsUpdateRequest): boolean {
    return this.publishCommand({
      action: 'update_settings',
      ...settings,
    });
  }

  isConnected(): boolean {
    return Boolean(this.client?.connected);
  }

  disconnect(): void {
    if (this.client) {
      this.client.end(true);
      this.client = null;
    }
  }
}
