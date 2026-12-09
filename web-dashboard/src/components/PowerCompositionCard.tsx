import React from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ElectricalMetrics } from '../types/telemetry';

interface PowerCompositionCardProps {
  electrical: ElectricalMetrics;
}

export const PowerCompositionCard: React.FC<PowerCompositionCardProps> = ({ electrical }) => {
  const p = electrical.active_power_w;
  const q = electrical.reactive_power_var;
  const s = electrical.apparent_power_va;
  const pfPercent = Math.round(Math.min(1, Math.max(0, electrical.power_factor)) * 100);

  const chartData = [
    { name: 'Active (P)', value: Number(p.toFixed(2)), unit: 'W', fill: '#10b981' },
    { name: 'Reactive (Q)', value: Number(q.toFixed(2)), unit: 'VAR', fill: '#f59e0b' },
    { name: 'Apparent (S)', value: Number(s.toFixed(2)), unit: 'VA', fill: '#6366f1' },
  ];

  const denom = Math.max(s, 0.001);
  const pRatio = Math.min(100, Math.max(0, (p / denom) * 100));
  const qRatio = Math.min(100 - pRatio, Math.max(0, (q / denom) * 100));

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/90 p-5 flex flex-col justify-between">
      <div>
        <div className="flex items-center justify-between mb-1">
          <h2 className="text-sm font-semibold text-slate-100">
            Power Composition (P / Q / S)
          </h2>
          <span className="text-xs px-2 py-0.5 rounded-full bg-slate-800 text-emerald-300 border border-slate-700">
            Efficiency PF: {pfPercent}%
          </span>
        </div>
        <p className="text-xs text-slate-400 mb-4">
          Active Power (W), Reactive Power (VAR), and Apparent Power (VA)
        </p>

        <div className="h-44 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 6, right: 8, left: -12, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
              <XAxis
                dataKey="name"
                tick={{ fill: '#94a3b8', fontSize: 11 }}
                axisLine={{ stroke: '#334155' }}
                tickLine={false}
              />
              <YAxis
                tick={{ fill: '#94a3b8', fontSize: 11 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                cursor={{ fill: 'rgba(148,163,184,0.08)' }}
                contentStyle={{
                  backgroundColor: '#0f172a',
                  borderColor: '#334155',
                  borderRadius: '8px',
                  fontSize: '12px',
                  color: '#f8fafc',
                }}
                formatter={(value: number, _name: string, props: { payload?: { unit?: string } }) => [
                  `${value} ${props.payload?.unit ?? ''}`,
                  'Magnitude',
                ]}
              />
              <Bar dataKey="value" radius={[6, 6, 0, 0]} maxBarSize={52}>
                {chartData.map((entry) => (
                  <Cell key={entry.name} fill={entry.fill} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="mt-4 pt-3 border-t border-slate-800">
        <div className="flex justify-between text-xs text-slate-400 mb-1.5">
          <span>Active P: {p.toFixed(1)} W</span>
          <span>Reactive Q: {q.toFixed(1)} VAR</span>
          <span>Apparent S: {s.toFixed(1)} VA</span>
        </div>
        <div className="h-2.5 w-full rounded-full bg-slate-800 overflow-hidden flex">
          <div className="bg-emerald-500 h-full transition-all" style={{ width: `${pRatio}%` }} />
          <div className="bg-amber-500 h-full transition-all" style={{ width: `${qRatio}%` }} />
        </div>
      </div>
    </div>
  );
};
