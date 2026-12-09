import { useCallback, useEffect, useRef, useState } from 'react';
import { ActiveTab, HeaderBar } from './components/HeaderBar';
import { AlertBanner } from './components/AlertBanner';
import { MetricsGrid } from './components/MetricsGrid';
import { PowerCompositionCard } from './components/PowerCompositionCard';
import { RealtimeCharts } from './components/RealtimeCharts';
import { BillingResetCard } from './components/BillingResetCard';
import { SettingsPanel } from './components/SettingsPanel';
import { OtaUpdater } from './components/OtaUpdater';
import { AdminMqttCredentials, AdminPinModal } from './components/AdminPinModal';
import {
  ConnectionConfig,
  HistoryPoint,
  SettingsUpdateRequest,
  TelemetryPayload,
} from './types/telemetry';
import {
  fetchEsp32Metrics,
  resetEsp32Kwh,
  updateEsp32Settings,
} from './services/esp32Api';
import { WattMqttClient } from './services/mqttService';
import { generateDemoTelemetry } from './utils/format';

const STORAGE_KEY = 'smart_watt_meter_web_config_v1';
const ADMIN_SESSION_KEY = 'smart_watt_meter_admin_unlocked_v1';
const ADMIN_MQTT_SESSION_KEY = 'smart_watt_meter_admin_mqtt_v1';
const MAX_HISTORY_POINTS = 100;

const DEFAULT_CONFIG: ConnectionConfig = {
  mode: 'mqtt',
  mqttWsUrl: '',
  mqttUsername: '',
  mqttPassword: '',
  deviceId: 'wattmeter-pzem-01',
  esp32Host: '192.168.4.1',
};

function loadSavedConfig(): ConnectionConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_CONFIG;
    return { ...DEFAULT_CONFIG, ...(JSON.parse(raw) as Partial<ConnectionConfig>) };
  } catch {
    return DEFAULT_CONFIG;
  }
}

const INITIAL_TELEMETRY: TelemetryPayload = {
  device_id: 'wattmeter-pzem-01',
  uptime_sec: 0,
  rssi: -127,
  electrical: {
    voltage_v: 0,
    current_a: 0,
    active_power_w: 0,
    apparent_power_va: 0,
    reactive_power_var: 0,
    power_factor: 0,
    energy_kwh: 0,
    frequency_hz: 50,
  },
  billing: {
    tariff_per_kwh: 1444.7,
    estimated_cost_idr: 0,
  },
  alert_status: {
    status: 'NORMAL',
    ble_connected: false,
  },
};

export function App() {
  const isHttpsHosted =
    typeof window !== 'undefined' && window.location.protocol === 'https:';
  const [config, setConfig] = useState<ConnectionConfig>(() => {
    const saved = loadSavedConfig();
    if (isHttpsHosted && saved.mode === 'local') {
      return { ...saved, mode: 'mqtt' };
    }
    return saved;
  });
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [isAdmin, setIsAdmin] = useState<boolean>(() => {
    try {
      if (sessionStorage.getItem(ADMIN_SESSION_KEY) !== '1') return false;
      if (isHttpsHosted && !sessionStorage.getItem(ADMIN_MQTT_SESSION_KEY)) return false;
      return true;
    } catch {
      return false;
    }
  });
  const [pinModalOpen, setPinModalOpen] = useState<boolean>(false);
  const [pendingTab, setPendingTab] = useState<ActiveTab | null>(null);
  const [adminMqttOverride, setAdminMqttOverride] = useState<AdminMqttCredentials | null>(() => {
    try {
      const raw = sessionStorage.getItem(ADMIN_MQTT_SESSION_KEY);
      return raw ? (JSON.parse(raw) as AdminMqttCredentials) : null;
    } catch {
      return null;
    }
  });
  const [viewerMqttConfig, setViewerMqttConfig] = useState<{
    mqttWsUrl: string;
    mqttUsername: string;
    mqttPassword: string;
    deviceId: string;
  } | null>(null);
  const [telemetry, setTelemetry] = useState<TelemetryPayload>(INITIAL_TELEMETRY);
  const [history, setHistory] = useState<HistoryPoint[]>([]);
  const [connectionStatus, setConnectionStatus] = useState<
    'connecting' | 'connected' | 'disconnected' | 'error'
  >('connecting');
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState<number>(Date.now());
  const [toast, setToast] = useState<string | null>(null);

  const [tariffPerKwh, setTariffPerKwh] = useState<number>(1444.7);
  const [vMax, setVMax] = useState<number>(240.0);
  const [iMax, setIMax] = useState<number>(16.0);

  const mqttRef = useRef<WattMqttClient | null>(null);
  const telemetryRef = useRef<TelemetryPayload>(INITIAL_TELEMETRY);
  const thresholdSyncHoldUntilRef = useRef<number>(0);

  const pushTelemetry = useCallback((next: TelemetryPayload) => {
    telemetryRef.current = next;
    setTelemetry(next);
    const now = Date.now();
    if (now >= thresholdSyncHoldUntilRef.current) {
      setTariffPerKwh(next.billing.tariff_per_kwh);
      if (typeof next.alert_status.v_max === 'number') {
        setVMax(next.alert_status.v_max);
      }
      if (typeof next.alert_status.i_max === 'number') {
        setIMax(next.alert_status.i_max);
      }
    }
    const ts = now;
    setLastUpdatedAt(ts);

    const point: HistoryPoint = {
      time: new Date(ts).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
      timestamp: ts,
      voltage_v: next.electrical.voltage_v,
      current_a: next.electrical.current_a,
      active_power_w: next.electrical.active_power_w,
      apparent_power_va: next.electrical.apparent_power_va,
      reactive_power_var: next.electrical.reactive_power_var,
      estimated_cost_idr: next.billing.estimated_cost_idr,
    };

    setHistory((prev) => [...prev.slice(-(MAX_HISTORY_POINTS - 1)), point]);
  }, []);

  // 1-second clock for offline >30s staleness detection
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Automatically load read-only viewer MQTT config from Vercel (/api/mqtt-config)
  useEffect(() => {
    let cancelled = false;
    void fetch('/api/mqtt-config', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            configured?: boolean;
            mqttWsUrl?: string;
            mqttUsername?: string;
            mqttPassword?: string;
            deviceId?: string;
          } | null
        ) => {
          if (cancelled || !data?.configured || !data.mqttWsUrl) return;
          setViewerMqttConfig({
            mqttWsUrl: data.mqttWsUrl,
            mqttUsername: data.mqttUsername ?? '',
            mqttPassword: data.mqttPassword ?? '',
            deviceId: data.deviceId || 'wattmeter-pzem-01',
          });
        }
      )
      .catch(() => {
        // Local dev without Vercel serverless runtime — rely on manual config if needed
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const effectiveMqttWsUrl =
    (isAdmin && adminMqttOverride?.mqttWsUrl) ||
    config.mqttWsUrl ||
    viewerMqttConfig?.mqttWsUrl ||
    '';
  const effectiveMqttUser =
    (isAdmin && adminMqttOverride?.mqttUsername) ||
    (config.mqttWsUrl ? config.mqttUsername : viewerMqttConfig?.mqttUsername ?? '');
  const effectiveMqttPass =
    (isAdmin && adminMqttOverride?.mqttPassword) ||
    (config.mqttWsUrl ? config.mqttPassword : viewerMqttConfig?.mqttPassword ?? '');
  const effectiveDeviceId =
    config.deviceId || viewerMqttConfig?.deviceId || 'wattmeter-pzem-01';

  // Manage MQTT / Local HTTP / Demo 10s lifecycle
  useEffect(() => {
    mqttRef.current?.disconnect();
    mqttRef.current = null;

    if (config.mode === 'mqtt') {
      const client = new WattMqttClient();
      mqttRef.current = client;
      client.connect(
        effectiveMqttWsUrl,
        effectiveDeviceId,
        effectiveMqttUser,
        effectiveMqttPass,
        {
          onStatus: (status, detail) => {
            setConnectionStatus(status);
            if (status === 'error' && detail) {
              setToast(`MQTT Error: ${detail}`);
            }
          },
          onTelemetry: (payload) => pushTelemetry(payload),
        }
      );
      return () => {
        client.disconnect();
      };
    }

    if (config.mode === 'local') {
      let cancelled = false;
      const poll = async () => {
        try {
          setConnectionStatus((prev) => (prev === 'connected' ? 'connected' : 'connecting'));
          const data = await fetchEsp32Metrics(config.esp32Host);
          if (!cancelled) {
            setConnectionStatus('connected');
            pushTelemetry(data);
          }
        } catch {
          if (!cancelled) setConnectionStatus('error');
        }
      };
      void poll();
      const interval = window.setInterval(() => {
        void poll();
      }, 10000);
      return () => {
        cancelled = true;
        window.clearInterval(interval);
      };
    }

    // Demo 10s mode (offline self-contained verification)
    setConnectionStatus('connected');
    const first = generateDemoTelemetry(null, tariffPerKwh, vMax, iMax, config.deviceId);
    pushTelemetry(first);
    const demoTimer = window.setInterval(() => {
      const next = generateDemoTelemetry(
        telemetryRef.current,
        tariffPerKwh,
        vMax,
        iMax,
        config.deviceId
      );
      pushTelemetry(next);
    }, 10000);

    return () => window.clearInterval(demoTimer);
  }, [
    config.mode,
    effectiveMqttWsUrl,
    effectiveMqttUser,
    effectiveMqttPass,
    effectiveDeviceId,
    config.esp32Host,
    pushTelemetry,
  ]);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 4500);
  };

  const handleSaveConnectionConfig = (next: ConnectionConfig) => {
    setConfig(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  };

  const handleResetKwh = async () => {
    if (config.mode === 'demo') {
      const zeroed: TelemetryPayload = {
        ...telemetryRef.current,
        electrical: { ...telemetryRef.current.electrical, energy_kwh: 0 },
        billing: { ...telemetryRef.current.billing, estimated_cost_idr: 0 },
      };
      pushTelemetry(zeroed);
      showToast('Demo kWh counter reset to 0.000 kWh.');
      return;
    }

    if (config.mode === 'local') {
      const res = await resetEsp32Kwh(config.esp32Host);
      showToast(res.message);
      return;
    }

    const ok = mqttRef.current?.publishResetKwh() ?? false;
    if (ok) {
      showToast(`Sent reset_kwh command to smartmeter/${config.deviceId}/command`);
    } else {
      try {
        const res = await resetEsp32Kwh(config.esp32Host);
        showToast(res.message);
      } catch {
        showToast('MQTT disconnected and ESP32 Local HTTP unreachable.');
      }
    }
  };

  const handlePushDeviceSettings = async (
    payload: SettingsUpdateRequest,
    targets: { viaHttp: boolean; viaMqtt: boolean }
  ): Promise<string> => {
    if (config.mode === 'demo') {
      showToast('Updated local simulation tariff & alert thresholds.');
      return 'Updated local simulation settings.';
    }
    if (targets.viaHttp || (payload.wifi_ssid && payload.wifi_ssid.length > 0)) {
      const res = await updateEsp32Settings(config.esp32Host, payload);
      return res.message;
    }
    if (targets.viaMqtt && mqttRef.current?.publishSettingsUpdate(payload)) {
      thresholdSyncHoldUntilRef.current = Date.now() + 6000;
      return `Settings command published to smartmeter/${config.deviceId}/command`;
    }
    const res = await updateEsp32Settings(config.esp32Host, payload);
    return res.message;
  };

  const secondsSinceLast =
    lastUpdatedAt !== null ? Math.floor((nowMs - lastUpdatedAt) / 1000) : null;
  const isStaleOffline =
    config.mode !== 'demo' && secondsSinceLast !== null && secondsSinceLast > 30;

  const handleTabRequest = (tab: ActiveTab) => {
    if (tab !== 'dashboard' && !isAdmin) {
      setPendingTab(tab);
      setPinModalOpen(true);
      return;
    }
    setActiveTab(tab);
  };

  const handleAdminUnlocked = (adminMqtt: AdminMqttCredentials | null) => {
    setIsAdmin(true);
    setAdminMqttOverride(adminMqtt);
    setPinModalOpen(false);
    try {
      sessionStorage.setItem(ADMIN_SESSION_KEY, '1');
      if (adminMqtt) {
        sessionStorage.setItem(ADMIN_MQTT_SESSION_KEY, JSON.stringify(adminMqtt));
      } else {
        sessionStorage.removeItem(ADMIN_MQTT_SESSION_KEY);
      }
    } catch {
      // Ignore storage error
    }
    if (pendingTab) {
      setActiveTab(pendingTab);
      setPendingTab(null);
    }
    showToast(
      adminMqtt
        ? 'Mode Admin aktif (koneksi MQTT naik ke akun Admin).'
        : 'Mode Admin aktif untuk sesi ini.'
    );
  };

  const handleLockAdmin = () => {
    setIsAdmin(false);
    setAdminMqttOverride(null);
    setActiveTab('dashboard');
    try {
      sessionStorage.removeItem(ADMIN_SESSION_KEY);
      sessionStorage.removeItem(ADMIN_MQTT_SESSION_KEY);
    } catch {
      // Ignore storage error
    }
    showToast('Dashboard dikunci kembali ke mode Read-Only (Viewer).');
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      <HeaderBar
        activeTab={activeTab}
        onTabChange={handleTabRequest}
        mode={config.mode}
        onModeChange={(mode) => handleSaveConnectionConfig({ ...config, mode })}
        connectionStatus={connectionStatus}
        deviceId={telemetry.device_id || config.deviceId}
        rssi={telemetry.rssi}
        lastUpdatedAt={lastUpdatedAt}
        isAdmin={isAdmin}
        isHttpsHosted={isHttpsHosted}
        onOpenAdminLogin={() => {
          setPendingTab(null);
          setPinModalOpen(true);
        }}
        onLockAdmin={handleLockAdmin}
      />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">
        {toast ? (
          <div className="mb-4 rounded-xl border border-sky-500/40 bg-sky-950/50 px-4 py-2.5 text-xs font-medium text-sky-200">
            {toast}
          </div>
        ) : null}

        <AlertBanner
          alertState={telemetry.alert_status.status}
          sensorConnected={telemetry.alert_status.sensor_connected}
          isStaleOffline={isStaleOffline}
          voltage={telemetry.electrical.voltage_v}
          current={telemetry.electrical.current_a}
          vMax={vMax}
          iMax={iMax}
          secondsSinceLastPacket={secondsSinceLast}
        />

        {activeTab === 'dashboard' ? (
          <div className="space-y-6">
            <MetricsGrid
              telemetry={telemetry}
              vMax={vMax}
              iMax={iMax}
              lastUpdatedAt={lastUpdatedAt}
            />

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2">
                <RealtimeCharts history={history} deviceId={config.deviceId} />
              </div>
              <div className="space-y-6">
                <PowerCompositionCard electrical={telemetry.electrical} />
              </div>
            </div>

            <BillingResetCard
              telemetry={telemetry}
              isAdmin={isAdmin}
              isHttpsHosted={isHttpsHosted}
              onResetKwh={handleResetKwh}
              onGoToSettings={() => handleTabRequest('settings')}
              onOpenAdminLogin={() => {
                setPendingTab(null);
                setPinModalOpen(true);
              }}
            />
          </div>
        ) : null}

        {activeTab === 'settings' && isAdmin && !isHttpsHosted ? (
          <SettingsPanel
            config={config}
            isHttpsHosted={isHttpsHosted}
            tariffPerKwh={tariffPerKwh}
            vMax={vMax}
            iMax={iMax}
            onPushDeviceSettings={handlePushDeviceSettings}
            onUpdateLocalThresholds={(t, v, i) => {
              setTariffPerKwh(t);
              setVMax(v);
              setIMax(i);
            }}
          />
        ) : null}

        {activeTab === 'ota' && isAdmin && !isHttpsHosted ? (
          <OtaUpdater esp32Host={config.esp32Host} />
        ) : null}
      </main>

      <AdminPinModal
        open={pinModalOpen}
        onCancel={() => {
          setPinModalOpen(false);
          setPendingTab(null);
        }}
        onUnlocked={handleAdminUnlocked}
      />
    </div>
  );
}

export default App;
