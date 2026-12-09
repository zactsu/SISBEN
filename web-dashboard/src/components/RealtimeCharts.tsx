import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { HistoryPoint, HistoryRange } from '../types/telemetry';
import { fetchHistoryFromApi, SupabaseHistoryResult } from '../services/supabaseService';

interface RealtimeChartsProps {
  history: HistoryPoint[];
  deviceId: string;
}

type ChartSeriesView = 'cost' | 'power' | 'voltage' | 'current';

const RANGE_OPTIONS: { id: HistoryRange; label: string }[] = [
  { id: 'live', label: 'Live (3s)' },
  { id: '15m', label: '15M' },
  { id: '1h', label: '1H' },
  { id: '1d', label: '1D' },
  { id: '1w', label: '1W' },
  { id: '1mo', label: '1Mo' },
  { id: 'all', label: 'ALL (2Y)' },
];

export const RealtimeCharts: React.FC<RealtimeChartsProps> = ({
  history,
  deviceId,
}) => {
  const [view, setView] = useState<ChartSeriesView>('cost');
  const [range, setRange] = useState<HistoryRange>('live');
  const [cloudData, setCloudData] = useState<SupabaseHistoryResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadCloudRange = useCallback(
    async (targetRange: Exclude<HistoryRange, 'live'>) => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await fetchHistoryFromApi(deviceId, targetRange);
        setCloudData(res);
      } catch (err) {
        setCloudData(null);
        setErrorMsg(
          err instanceof Error ? err.message : 'Gagal mengambil riwayat dari server'
        );
      } finally {
        setLoading(false);
      }
    },
    [deviceId]
  );

  useEffect(() => {
    if (range === 'live') {
      setErrorMsg(null);
      return;
    }
    void loadCloudRange(range);
  }, [range, loadCloudRange]);

  const activePoints = range === 'live' ? history : cloudData?.points ?? [];

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/90 p-5">
      <div className="flex flex-col gap-3 mb-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">
              {range === 'live'
                ? 'Real-Time Trend Graph (3-Second Smooth Live)'
                : `Historical Energy Chart — ${range.toUpperCase()} (Supabase)`}
            </h2>
            <p className="text-xs text-slate-400">
              {range === 'live'
                ? `Auto-scrolling window of last ${history.length} readings (max 100 samples)`
                : cloudData
                  ? `${cloudData.points.length} titik resolusi tinggi dari ${cloudData.totalSamples} sampel`
                  : 'Riwayat permanen 2 tahun dengan auto rata-rata'}
            </p>
          </div>

          <div className="inline-flex rounded-lg bg-slate-950 p-1 border border-slate-800 text-xs self-start sm:self-auto">
            {(
              [
                { id: 'cost', label: 'Cost (Rp)' },
                { id: 'power', label: 'Power (W)' },
                { id: 'voltage', label: 'Voltage (V)' },
                { id: 'current', label: 'Current (A)' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setView(tab.id)}
                className={`px-2.5 py-1 rounded-md font-medium transition ${
                  view === tab.id
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Currency-style Timeframe Selector */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex flex-wrap rounded-lg bg-slate-950 p-1 border border-slate-800 text-xs gap-0.5">
            {RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRange(opt.id)}
                className={`px-2.5 py-1 rounded-md font-semibold transition ${
                  range === opt.id
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {range !== 'live' ? (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {cloudData ? (
                <div className="flex items-center gap-3 text-slate-300 bg-slate-950 border border-slate-800 rounded-lg px-3 py-1">
                  <span>
                    Min: <strong className="text-sky-300">{cloudData.minPowerW.toFixed(1)} W</strong>
                  </span>
                  <span>
                    Avg: <strong className="text-emerald-300">{cloudData.avgPowerW.toFixed(1)} W</strong>
                  </span>
                  <span>
                    Peak: <strong className="text-amber-300">{cloudData.maxPowerW.toFixed(1)} W</strong>
                  </span>
                </div>
              ) : null}
              <button
                type="button"
                disabled={loading}
                onClick={() => void loadCloudRange(range)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>
          ) : null}
        </div>
      </div>

      {errorMsg ? (
        <div className="mb-3 rounded-lg border border-amber-500/40 bg-amber-950/40 px-3 py-2 text-xs text-amber-200">
          {errorMsg}
        </div>
      ) : null}

      <div className="h-72 w-full">
        {loading ? (
          <div className="h-full flex items-center justify-center text-sm text-slate-400">
            Memuat data historis {range.toUpperCase()}...
          </div>
        ) : activePoints.length === 0 ? (
          <div className="h-full flex items-center justify-center text-sm text-slate-500 text-center px-4">
            {range === 'live'
              ? 'Waiting for first 3-second telemetry packet...'
              : 'Belum ada data tersimpan untuk rentang waktu ini.'}
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={activePoints} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="gradCost" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#a855f7" stopOpacity={0.35} />
                  <stop offset="95%" stopColor="#a855f7" stopOpacity={0.02} />
                </linearGradient>
                <linearGradient id="gradPower" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                  <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
                </linearGradient>
                <linearGradient id="gradVoltage" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#38bdf8" stopOpacity={0.28} />
                  <stop offset="95%" stopColor="#38bdf8" stopOpacity={0.02} />
                </linearGradient>
                <linearGradient id="gradCurrent" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.28} />
                  <stop offset="95%" stopColor="#f59e0b" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis
                dataKey="time"
                tick={{ fill: '#94a3b8', fontSize: 11 }}
                axisLine={{ stroke: '#334155' }}
                minTickGap={24}
              />
              <YAxis
                yAxisId="left"
                tick={{ fill: '#94a3b8', fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                tickFormatter={
                  view === 'cost'
                    ? (val: number) => `Rp ${Math.round(val).toLocaleString('id-ID')}`
                    : undefined
                }
                width={view === 'cost' ? 76 : 48}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#0f172a',
                  borderColor: '#334155',
                  borderRadius: '8px',
                  fontSize: '12px',
                  color: '#f8fafc',
                }}
                formatter={
                  view === 'cost'
                    ? (val: number) => [`Rp ${Number(val).toLocaleString('id-ID', { maximumFractionDigits: 2 })}`, 'Estimated Cost']
                    : undefined
                }
              />
              <Legend wrapperStyle={{ fontSize: '12px' }} />

              {view === 'cost' ? (
                <Area
                  yAxisId="left"
                  type="monotone"
                  dataKey="estimated_cost_idr"
                  name="Estimated Cost (Rp)"
                  stroke="#a855f7"
                  strokeWidth={2.2}
                  fill="url(#gradCost)"
                  dot={false}
                  isAnimationActive={false}
                />
              ) : null}

              {view === 'power' ? (
                <Area
                  yAxisId="left"
                  type="monotone"
                  dataKey="active_power_w"
                  name="Active Power (W)"
                  stroke="#10b981"
                  strokeWidth={2.2}
                  fill="url(#gradPower)"
                  dot={false}
                  isAnimationActive={false}
                />
              ) : null}

              {view === 'voltage' ? (
                <Area
                  yAxisId="left"
                  type="monotone"
                  dataKey="voltage_v"
                  name="Voltage (V)"
                  stroke="#38bdf8"
                  strokeWidth={2}
                  fill="url(#gradVoltage)"
                  dot={false}
                  isAnimationActive={false}
                />
              ) : null}

              {view === 'current' ? (
                <Area
                  yAxisId="left"
                  type="monotone"
                  dataKey="current_a"
                  name="Current (A)"
                  stroke="#f59e0b"
                  strokeWidth={2}
                  fill="url(#gradCurrent)"
                  dot={false}
                  isAnimationActive={false}
                />
              ) : null}
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
};
