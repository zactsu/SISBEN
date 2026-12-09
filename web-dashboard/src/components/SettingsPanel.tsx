import React, { useEffect, useState } from 'react';
import { RefreshCw, Save, ShieldAlert } from 'lucide-react';
import { ConnectionConfig, DeviceSettings, SettingsUpdateRequest } from '../types/telemetry';
import { fetchEsp32Settings } from '../services/esp32Api';

interface SettingsPanelProps {
  config: ConnectionConfig;
  isHttpsHosted: boolean;
  tariffPerKwh: number;
  vMax: number;
  iMax: number;
  onPushDeviceSettings: (
    payload: SettingsUpdateRequest,
    targets: { viaHttp: boolean; viaMqtt: boolean }
  ) => Promise<string>;
  onUpdateLocalThresholds: (tariff: number, vMax: number, iMax: number) => void;
}

export const SettingsPanel: React.FC<SettingsPanelProps> = ({
  config,
  isHttpsHosted,
  tariffPerKwh,
  vMax,
  iMax,
  onPushDeviceSettings,
  onUpdateLocalThresholds,
}) => {
  const [tariff, setTariff] = useState(String(tariffPerKwh));
  const [vMaxStr, setVMaxStr] = useState(String(vMax));
  const [iMaxStr, setIMaxStr] = useState(String(iMax));

  const [espInfo, setEspInfo] = useState<DeviceSettings | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setTariff(String(tariffPerKwh));
  }, [tariffPerKwh]);

  useEffect(() => {
    setVMaxStr(String(vMax));
  }, [vMax]);

  useEffect(() => {
    setIMaxStr(String(iMax));
  }, [iMax]);

  const loadFromEsp32 = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const s = await fetchEsp32Settings(config.esp32Host);
      setEspInfo(s);
      setTariff(String(s.tariff_per_kwh));
      setVMaxStr(String(s.v_max));
      setIMaxStr(String(s.i_max));
      onUpdateLocalThresholds(s.tariff_per_kwh, s.v_max, s.i_max);
      setFeedback({
        kind: 'ok',
        text: `Loaded NVS settings from ${s.ip_address} (offline buffered logs: ${s.offline_log_count})`,
      });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Unable to reach ESP32 local webserver',
      });
    } finally {
      setBusy(false);
    }
  };

  const handlePushNvs = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const tVal = parseFloat(tariff);
      const vVal = parseFloat(vMaxStr);
      const iVal = parseFloat(iMaxStr);

      if (!Number.isFinite(tVal) || tVal < 0) throw new Error('Invalid tariff Rp/kWh');
      if (!Number.isFinite(vVal) || vVal < 100) throw new Error('Vmax must be >= 100 V');
      if (!Number.isFinite(iVal) || iVal < 0.5) throw new Error('Imax must be >= 0.5 A');

      const payload: SettingsUpdateRequest = {
        tariff_per_kwh: tVal,
        v_max: vVal,
        i_max: iVal,
      };

      onUpdateLocalThresholds(tVal, vVal, iVal);
      const msg = await onPushDeviceSettings(payload, {
        viaHttp: config.mode === 'local',
        viaMqtt: config.mode === 'mqtt',
      });
      setFeedback({ kind: 'ok', text: msg });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to update NVS settings',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {feedback ? (
        <div
          className={`rounded-xl border px-4 py-3 text-sm ${
            feedback.kind === 'ok'
              ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-200'
              : 'border-rose-500/40 bg-rose-950/40 text-rose-200'
          }`}
        >
          {feedback.text}
        </div>
      ) : null}

      <div className="max-w-3xl mx-auto space-y-6">
        <form
          onSubmit={handlePushNvs}
          className="rounded-xl border border-slate-800 bg-slate-900/90 p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-amber-400" />
              <h2 className="text-sm font-semibold text-slate-100">
                ESP32 NVS Settings (Tariff &amp; Software Alerts)
              </h2>
            </div>
            {!isHttpsHosted ? (
              <button
                type="button"
                disabled={busy}
                onClick={loadFromEsp32}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-800 text-xs text-slate-200 hover:bg-slate-700"
              >
                <RefreshCw className="h-3 w-3" /> Read from ESP32
              </button>
            ) : null}
          </div>

          {espInfo ? (
            <div className="text-xs rounded-lg bg-slate-950 border border-slate-800 px-3 py-2 text-slate-300">
              ESP32 IP: <span className="font-mono">{espInfo.ip_address}</span> &bull; Wi-Fi:{' '}
              {espInfo.wifi_connected ? 'STA Connected' : espInfo.ap_mode ? 'AP Fallback' : 'Offline'}
            </div>
          ) : null}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Tariff (Rp / kWh)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={tariff}
                onChange={(e) => setTariff(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
                required
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Vmax Alert (V)</label>
              <input
                type="number"
                step="0.1"
                min="100"
                value={vMaxStr}
                onChange={(e) => setVMaxStr(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
                required
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Imax Alert (A)</label>
              <input
                type="number"
                step="0.1"
                min="0.5"
                value={iMaxStr}
                onChange={(e) => setIMaxStr(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
                required
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {busy ? 'Saving...' : 'Save to ESP32 NVS'}
          </button>
        </form>
      </div>
    </div>
  );
};
