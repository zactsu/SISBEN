import { AlertState, TelemetryPayload } from '../types/telemetry';

export function formatIdr(value: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Number.isFinite(value) ? value : 0);
}

export function formatNumber(value: number, decimals: number): string {
  if (!Number.isFinite(value)) return '0';
  return value.toFixed(decimals);
}

export function formatUptime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m ${secs}s`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

export function normalizeTelemetryPayload(raw: unknown): TelemetryPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const e = (obj.electrical ?? {}) as Record<string, unknown>;
  const b = (obj.billing ?? {}) as Record<string, unknown>;
  const a = (obj.alert_status ?? {}) as Record<string, unknown>;

  const v = Number(e.voltage_v ?? 0);
  const i = Number(e.current_a ?? 0);
  const p = Number(e.active_power_w ?? 0);
  const s = Number.isFinite(Number(e.apparent_power_va))
    ? Number(e.apparent_power_va)
    : v * i;
  const q = Number.isFinite(Number(e.reactive_power_var))
    ? Number(e.reactive_power_var)
    : Math.sqrt(Math.max(0, s * s - p * p));
  const pf = Number(e.power_factor ?? (s > 0 ? Math.min(1, p / s) : 0));
  const energy = Number(e.energy_kwh ?? 0);
  const freq = Number(e.frequency_hz ?? 50);
  const tariff = Number(b.tariff_per_kwh ?? 1444.7);
  const cost = Number.isFinite(Number(b.estimated_cost_idr))
    ? Number(b.estimated_cost_idr)
    : energy * tariff;

  const rawStatus = String(a.status ?? 'NORMAL');
  const status: AlertState =
    rawStatus === 'OVER_VOLTAGE' || rawStatus === 'OVER_CURRENT'
      ? rawStatus
      : 'NORMAL';

  return {
    device_id: String(obj.device_id ?? 'wattmeter-pzem-01'),
    uptime_sec: Number(obj.uptime_sec ?? 0),
    rssi: Number(obj.rssi ?? -60),
    electrical: {
      voltage_v: v,
      current_a: i,
      active_power_w: p,
      apparent_power_va: s,
      reactive_power_var: q,
      power_factor: pf,
      energy_kwh: energy,
      frequency_hz: freq,
    },
    billing: {
      tariff_per_kwh: tariff,
      estimated_cost_idr: cost,
    },
    alert_status: {
      status,
      ble_connected: Boolean(a.ble_connected ?? false),
      sensor_connected:
        typeof a.sensor_connected === 'boolean' ? a.sensor_connected : true,
      v_max: Number.isFinite(Number(a.v_max)) && Number(a.v_max) >= 100 ? Number(a.v_max) : undefined,
      i_max: Number.isFinite(Number(a.i_max)) && Number(a.i_max) >= 0.5 ? Number(a.i_max) : undefined,
    },
  };
}

export function generateDemoTelemetry(
  prev: TelemetryPayload | null,
  tariffPerKwh: number,
  vMax: number,
  iMax: number,
  deviceId: string
): TelemetryPayload {
  const baseV = 221.4 + (Math.random() - 0.5) * 4.2;
  const baseI = 2.35 + (Math.random() - 0.5) * 0.45;
  const pf = Math.min(0.99, Math.max(0.84, 0.94 + (Math.random() - 0.5) * 0.04));
  const s = baseV * baseI;
  const p = s * pf;
  const q = Math.sqrt(Math.max(0, s * s - p * p));
  const prevEnergy = prev ? prev.electrical.energy_kwh : 14.825;
  const deltaKwh = (p / 1000) * (10 / 3600);
  const energy = prevEnergy + deltaKwh;
  const freq = 50.0 + (Math.random() - 0.5) * 0.14;

  let status: AlertState = 'NORMAL';
  if (baseV > vMax) status = 'OVER_VOLTAGE';
  else if (baseI > iMax) status = 'OVER_CURRENT';

  return {
    device_id: deviceId,
    uptime_sec: (prev ? prev.uptime_sec : 3590) + 10,
    rssi: Math.round(-58 + (Math.random() - 0.5) * 6),
    electrical: {
      voltage_v: Number(baseV.toFixed(1)),
      current_a: Number(baseI.toFixed(2)),
      active_power_w: Number(p.toFixed(1)),
      apparent_power_va: Number(s.toFixed(2)),
      reactive_power_var: Number(q.toFixed(2)),
      power_factor: Number(pf.toFixed(2)),
      energy_kwh: Number(energy.toFixed(3)),
      frequency_hz: Number(freq.toFixed(1)),
    },
    billing: {
      tariff_per_kwh: Number(tariffPerKwh.toFixed(2)),
      estimated_cost_idr: Number((energy * tariffPerKwh).toFixed(2)),
    },
    alert_status: {
      status,
      ble_connected: false,
      sensor_connected: true,
    },
  };
}
