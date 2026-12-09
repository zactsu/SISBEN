import { HistoryPoint, HistoryRange, SupabaseHistoryRow } from '../types/telemetry';

function formatBucketLabel(isoTime: string, range: Exclude<HistoryRange, 'live'>): string {
  const date = new Date(isoTime);
  if (Number.isNaN(date.getTime())) return isoTime;

  if (range === '15m') {
    return date.toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  }
  if (range === '1h' || range === '1d') {
    return date.toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  if (range === '1w') {
    return date.toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
    });
  }
  return date.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
  });
}

export interface SupabaseHistoryResult {
  points: HistoryPoint[];
  totalSamples: number;
  minPowerW: number;
  avgPowerW: number;
  maxPowerW: number;
}

export async function fetchHistoryFromApi(
  deviceId: string,
  range: Exclude<HistoryRange, 'live'>
): Promise<SupabaseHistoryResult> {
  const params = new URLSearchParams({
    device_id: deviceId.trim() || 'wattmeter-pzem-01',
    range,
  });

  const res = await fetch(`/api/history?${params.toString()}`, {
    method: 'GET',
    cache: 'no-store',
  });

  const body = (await res.json().catch(() => ({}))) as {
    rows?: SupabaseHistoryRow[];
    error?: string;
  };

  if (!res.ok) {
    throw new Error(body.error ?? `Gagal memuat riwayat (HTTP ${res.status})`);
  }

  const rows = Array.isArray(body.rows) ? body.rows : [];
  const points: HistoryPoint[] = rows.map((row) => ({
    time: formatBucketLabel(row.bucket_time, range),
    timestamp: new Date(row.bucket_time).getTime(),
    voltage_v: Number(row.avg_voltage_v ?? 0),
    current_a: Number(row.avg_current_a ?? 0),
    active_power_w: Number(row.avg_active_power_w ?? 0),
    apparent_power_va: Number(row.avg_apparent_power_va ?? 0),
    reactive_power_var: Number(row.avg_reactive_power_var ?? 0),
    estimated_cost_idr: Number(row.max_cost_idr ?? 0),
  }));

  const totalSamples = rows.reduce((acc, r) => acc + Number(r.sample_count ?? 0), 0);
  const powers = rows.map((r) => Number(r.avg_active_power_w ?? 0));
  const peaks = rows.map((r) => Number(r.max_active_power_w ?? r.avg_active_power_w ?? 0));

  return {
    points,
    totalSamples,
    minPowerW: powers.length > 0 ? Math.min(...powers) : 0,
    avgPowerW: powers.length > 0 ? powers.reduce((a, b) => a + b, 0) / powers.length : 0,
    maxPowerW: peaks.length > 0 ? Math.max(...peaks) : 0,
  };
}
