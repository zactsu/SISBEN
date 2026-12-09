import { DeviceSettings, SettingsUpdateRequest, TelemetryPayload } from '../types/telemetry';
import { normalizeTelemetryPayload } from '../utils/format';

function buildBaseUrl(esp32Host: string): string {
  const trimmed = esp32Host.trim().replace(/\/+$/, '');
  if (!trimmed) return 'http://192.168.4.1';
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }
  return `http://${trimmed}`;
}

export async function fetchEsp32Metrics(esp32Host: string): Promise<TelemetryPayload> {
  const res = await fetch(`${buildBaseUrl(esp32Host)}/api/metrics`, {
    method: 'GET',
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching /api/metrics`);
  }
  const json: unknown = await res.json();
  const parsed = normalizeTelemetryPayload(json);
  if (!parsed) {
    throw new Error('Invalid telemetry JSON from ESP32');
  }
  return parsed;
}

export async function fetchEsp32Settings(esp32Host: string): Promise<DeviceSettings> {
  const res = await fetch(`${buildBaseUrl(esp32Host)}/api/settings`, {
    method: 'GET',
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching /api/settings`);
  }
  return (await res.json()) as DeviceSettings;
}

export async function updateEsp32Settings(
  esp32Host: string,
  payload: SettingsUpdateRequest
): Promise<{ ok: boolean; message: string }> {
  const res = await fetch(`${buildBaseUrl(esp32Host)}/api/settings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as { ok?: boolean; message?: string };
  if (!res.ok || !data.ok) {
    throw new Error(data.message ?? `HTTP ${res.status}`);
  }
  return { ok: true, message: data.message ?? 'Saved to ESP32 NVS' };
}

export async function resetEsp32Kwh(
  esp32Host: string
): Promise<{ ok: boolean; message: string }> {
  const res = await fetch(`${buildBaseUrl(esp32Host)}/api/reset-kwh`, {
    method: 'POST',
  });
  const data = (await res.json()) as { ok?: boolean; message?: string };
  if (!res.ok || !data.ok) {
    throw new Error(data.message ?? `HTTP ${res.status}`);
  }
  return { ok: true, message: data.message ?? 'Energy reset queued' };
}

export function uploadEsp32Firmware(
  esp32Host: string,
  file: File,
  onProgress: (percent: number) => void
): Promise<{ ok: boolean; message: string }> {
  return new Promise((resolve, reject) => {
    const formData = new FormData();
    formData.append('update', file, file.name);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${buildBaseUrl(esp32Host)}/update`, true);

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        onProgress(Math.round((ev.loaded / ev.total) * 100));
      }
    };

    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText || '{}') as {
          ok?: boolean;
          message?: string;
        };
        if (xhr.status === 200 && parsed.ok !== false) {
          onProgress(100);
          resolve({
            ok: true,
            message: parsed.message ?? 'Firmware updated. ESP32 is rebooting...',
          });
        } else {
          reject(new Error(parsed.message ?? `OTA failed (HTTP ${xhr.status})`));
        }
      } catch {
        if (xhr.status === 200) {
          onProgress(100);
          resolve({ ok: true, message: 'Firmware updated. ESP32 is rebooting...' });
        } else {
          reject(new Error(`OTA failed (HTTP ${xhr.status})`));
        }
      }
    };

    xhr.onerror = () => {
      reject(new Error(`Cannot reach ${buildBaseUrl(esp32Host)}/update`));
    };

    xhr.send(formData);
  });
}
