import React from 'react';
import {
  Activity,
  BatteryCharging,
  Clock,
  Flame,
  Gauge,
  Radio,
  Waves,
  Zap,
} from 'lucide-react';
import { TelemetryPayload } from '../types/telemetry';
import { formatNumber } from '../utils/format';

interface MetricsGridProps {
  telemetry: TelemetryPayload;
  vMax: number;
  iMax: number;
  lastUpdatedAt: number | null;
}

export const MetricsGrid: React.FC<MetricsGridProps> = ({
  telemetry,
  vMax,
  iMax,
  lastUpdatedAt,
}) => {
  const e = telemetry.electrical;
  const updatedText = lastUpdatedAt
    ? new Date(lastUpdatedAt).toLocaleTimeString()
    : 'Waiting...';

  const cards = [
    {
      label: 'Voltage (V)',
      value: formatNumber(e.voltage_v, 1),
      unit: 'V',
      sub: `Max threshold: ${vMax.toFixed(1)} V`,
      icon: Zap,
      accent: 'text-sky-400',
      warn: e.voltage_v > vMax,
    },
    {
      label: 'Current (I)',
      value: formatNumber(e.current_a, 2),
      unit: 'A',
      sub: `Max threshold: ${iMax.toFixed(1)} A`,
      icon: Activity,
      accent: 'text-cyan-400',
      warn: e.current_a > iMax,
    },
    {
      label: 'Active Power (P)',
      value: formatNumber(e.active_power_w, 1),
      unit: 'W',
      sub: 'Direct PZEM-004T register',
      icon: Flame,
      accent: 'text-emerald-400',
      warn: false,
    },
    {
      label: 'Apparent Power (S)',
      value: formatNumber(e.apparent_power_va, 2),
      unit: 'VA',
      sub: 'Calculated: V × I',
      icon: Gauge,
      accent: 'text-indigo-400',
      warn: false,
    },
    {
      label: 'Reactive Power (Q)',
      value: formatNumber(e.reactive_power_var, 2),
      unit: 'VAR',
      sub: 'Calculated: √max(0, S² − P²)',
      icon: Waves,
      accent: 'text-amber-400',
      warn: false,
    },
    {
      label: 'Power Factor (PF)',
      value: formatNumber(e.power_factor, 2),
      unit: 'cosφ',
      sub: 'Range 0.00 – 1.00',
      icon: Radio,
      accent: 'text-violet-400',
      warn: false,
    },
    {
      label: 'Energy (E)',
      value: formatNumber(e.energy_kwh, 3),
      unit: 'kWh',
      sub: 'Cumulative non-volatile meter',
      icon: BatteryCharging,
      accent: 'text-teal-400',
      warn: false,
    },
    {
      label: 'Frequency (f)',
      value: formatNumber(e.frequency_hz, 1),
      unit: 'Hz',
      sub: `Updated: ${updatedText}`,
      icon: Clock,
      accent: 'text-pink-400',
      warn: false,
    },
  ];

  return (
    <section aria-label="8 Electrical Parameters">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className={`rounded-xl border p-4 transition ${
                card.warn
                  ? 'border-rose-500/70 bg-rose-950/25'
                  : 'border-slate-800 bg-slate-900/90 hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium uppercase tracking-wider text-slate-400">
                  {card.label}
                </span>
                <Icon className={`h-4 w-4 ${card.warn ? 'text-rose-400' : card.accent}`} />
              </div>
              <div className="mt-2.5 flex items-baseline gap-1.5">
                <span className="text-2xl sm:text-3xl font-bold tracking-tight tabular-nums text-slate-50">
                  {card.value}
                </span>
                <span className="text-sm font-medium text-slate-400">{card.unit}</span>
              </div>
              <p className="mt-2 text-xs text-slate-500">{card.sub}</p>
            </div>
          );
        })}
      </div>
    </section>
  );
};
