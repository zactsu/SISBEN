import React from 'react';
import { AlertTriangle, WifiOff } from 'lucide-react';
import { AlertState } from '../types/telemetry';

interface AlertBannerProps {
  alertState: AlertState;
  sensorConnected?: boolean;
  isStaleOffline: boolean;
  voltage: number;
  current: number;
  vMax: number;
  iMax: number;
  secondsSinceLastPacket: number | null;
}

export const AlertBanner: React.FC<AlertBannerProps> = ({
  alertState,
  sensorConnected = true,
  isStaleOffline,
  voltage,
  current,
  vMax,
  iMax,
  secondsSinceLastPacket,
}) => {
  const overVoltage = alertState === 'OVER_VOLTAGE' || voltage > vMax;
  const overCurrent = alertState === 'OVER_CURRENT' || current > iMax;
  const sensorMissing = sensorConnected === false;

  if (!overVoltage && !overCurrent && !isStaleOffline && !sensorMissing) {
    return null;
  }

  return (
    <div className="space-y-2 mb-5">
      {sensorMissing ? (
        <div className="flex items-start gap-3 rounded-xl border border-amber-500/60 bg-amber-950/50 px-4 py-3 text-amber-200">
          <AlertTriangle className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-semibold">
              Sensor PZEM-004T Tidak Terdeteksi (Disconnected)
            </p>
            <p className="text-xs text-amber-300/80 mt-0.5">
              Periksa kabel UART2 (TX → GPIO 18, RX → GPIO 19), suplai 5V/GND, dan pastikan tegangan AC 220V pada sensor menyala.
            </p>
          </div>
        </div>
      ) : null}
      {overVoltage ? (
        <div className="flex items-start gap-3 rounded-xl border border-rose-500/50 bg-rose-950/50 px-4 py-3 text-rose-200">
          <AlertTriangle className="h-5 w-5 text-rose-400 shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-semibold">
              OVER_VOLTAGE Warning — Line Voltage {voltage.toFixed(1)} V exceeds threshold ({vMax.toFixed(1)} V)
            </p>
            <p className="text-xs text-rose-300/80 mt-0.5">
              Pure monitoring mode active: inspect mains supply stability (no physical relay actuation).
            </p>
          </div>
        </div>
      ) : null}

      {overCurrent ? (
        <div className="flex items-start gap-3 rounded-xl border border-amber-500/50 bg-amber-950/40 px-4 py-3 text-amber-200">
          <AlertTriangle className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-semibold">
              OVER_CURRENT Warning — Load Current {current.toFixed(2)} A exceeds threshold ({iMax.toFixed(1)} A)
            </p>
            <p className="text-xs text-amber-300/80 mt-0.5">
              Pure monitoring mode active: inspect connected load draw.
            </p>
          </div>
        </div>
      ) : null}

      {isStaleOffline ? (
        <div className="flex items-start gap-3 rounded-xl border border-slate-700 bg-slate-900 px-4 py-3 text-slate-200">
          <WifiOff className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-semibold">
              Device Telemetry Delayed ({secondsSinceLastPacket ?? '>30'}s since last 10-second update)
            </p>
            <p className="text-xs text-slate-400 mt-0.5">
              Verify ESP32 Wi-Fi / MQTT broker connectivity or switch to Local HTTP / Demo mode.
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
};
