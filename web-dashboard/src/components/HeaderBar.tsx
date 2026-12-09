import React from 'react';
import { Activity, Lock, Radio, Settings, Unlock, UploadCloud, Wifi, Zap } from 'lucide-react';
import { ConnectionMode } from '../types/telemetry';

export type ActiveTab = 'dashboard' | 'settings' | 'ota';

interface HeaderBarProps {
  activeTab: ActiveTab;
  onTabChange: (tab: ActiveTab) => void;
  mode: ConnectionMode;
  onModeChange: (mode: ConnectionMode) => void;
  connectionStatus: 'connecting' | 'connected' | 'disconnected' | 'error';
  deviceId: string;
  rssi: number | null;
  lastUpdatedAt: number | null;
  isAdmin: boolean;
  isHttpsHosted: boolean;
  onOpenAdminLogin: () => void;
  onLockAdmin: () => void;
}

export const HeaderBar: React.FC<HeaderBarProps> = ({
  activeTab,
  onTabChange,
  mode,
  onModeChange,
  connectionStatus,
  deviceId,
  rssi,
  lastUpdatedAt,
  isAdmin,
  isHttpsHosted,
  onOpenAdminLogin,
  onLockAdmin,
}) => {
  const statusStyles = {
    connected: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
    connecting: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
    disconnected: 'bg-slate-800 text-slate-300 border-slate-700',
    error: 'bg-rose-500/15 text-rose-300 border-rose-500/40',
  }[connectionStatus];

  const dotColor = {
    connected: 'bg-emerald-400',
    connecting: 'bg-amber-400 animate-pulse',
    disconnected: 'bg-slate-400',
    error: 'bg-rose-400',
  }[connectionStatus];

  return (
    <header className="border-b border-slate-800 bg-slate-900/80 backdrop-blur sticky top-0 z-30">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-400">
            <Zap className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-100">
                Smart Watt Meter Online
              </h1>
              <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-slate-800 text-sky-300 border border-slate-700">
                PZEM-004T v4.0
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Pure Monitoring Edition &bull; <span className="text-slate-300">{deviceId}</span>
              {lastUpdatedAt ? (
                <> &bull; Last packet: {new Date(lastUpdatedAt).toLocaleTimeString()}</>
              ) : null}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs font-medium ${statusStyles}`}>
            <span className={`h-2 w-2 rounded-full ${dotColor}`} />
            <span className="capitalize">{mode === 'demo' ? 'Demo 10s' : connectionStatus}</span>
            {rssi !== null && rssi > -120 ? (
              <span className="inline-flex items-center gap-1 text-slate-300 border-l border-slate-700 pl-2">
                <Wifi className="h-3 w-3" /> {rssi} dBm
              </span>
            ) : null}
          </div>

          {!isHttpsHosted ? (
            <>
              <div className="inline-flex rounded-lg bg-slate-950 p-1 border border-slate-800 text-xs">
                <button
                  type="button"
                  onClick={() => onModeChange('mqtt')}
                  className={`px-2.5 py-1 rounded-md font-medium transition ${
                    mode === 'mqtt'
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  MQTT WS
                </button>
                <button
                  type="button"
                  onClick={() => onModeChange('local')}
                  className={`px-2.5 py-1 rounded-md font-medium transition ${
                    mode === 'local'
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  ESP32 Local
                </button>
                <button
                  type="button"
                  onClick={() => onModeChange('demo')}
                  className={`px-2.5 py-1 rounded-md font-medium transition ${
                    mode === 'demo'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <span className="inline-flex items-center gap-1">
                    <Radio className="h-3 w-3" /> Demo 10s
                  </span>
                </button>
              </div>

              <nav className="inline-flex rounded-lg bg-slate-950 p-1 border border-slate-800 text-xs">
                <button
                  type="button"
                  onClick={() => onTabChange('dashboard')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium transition ${
                    activeTab === 'dashboard'
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Activity className="h-3.5 w-3.5" /> Dashboard
                </button>
                <button
                  type="button"
                  onClick={() => onTabChange('settings')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium transition ${
                    activeTab === 'settings'
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {isAdmin ? <Settings className="h-3.5 w-3.5" /> : <Lock className="h-3 w-3 text-amber-400" />}
                  Settings
                </button>
                <button
                  type="button"
                  onClick={() => onTabChange('ota')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium transition ${
                    activeTab === 'ota'
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {isAdmin ? <UploadCloud className="h-3.5 w-3.5" /> : <Lock className="h-3 w-3 text-amber-400" />}
                  Web OTA
                </button>
              </nav>

              {isAdmin ? (
                <button
                  type="button"
                  onClick={onLockAdmin}
                  title="Kunci kembali mode Admin"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-emerald-500/40 bg-emerald-950/40 text-xs font-semibold text-emerald-300 hover:bg-emerald-900/50"
                >
                  <Unlock className="h-3.5 w-3.5" /> Lock
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onOpenAdminLogin}
                  title="Masuk mode Admin dengan PIN"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-900 text-xs font-semibold text-slate-300 hover:bg-slate-800"
                >
                  <Lock className="h-3.5 w-3.5 text-amber-400" /> Admin
                </button>
              )}
            </>
          ) : null}
        </div>
      </div>
    </header>
  );
};
