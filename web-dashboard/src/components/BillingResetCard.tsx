import React, { useState } from 'react';
import { Calculator, Lock, RotateCcw } from 'lucide-react';
import { TelemetryPayload } from '../types/telemetry';
import { formatIdr, formatUptime } from '../utils/format';
import { ResetConfirmModal } from './ResetConfirmModal';

interface BillingResetCardProps {
  telemetry: TelemetryPayload;
  isAdmin: boolean;
  isHttpsHosted: boolean;
  onResetKwh: () => Promise<void>;
  onGoToSettings: () => void;
  onOpenAdminLogin: () => void;
}

export const BillingResetCard: React.FC<BillingResetCardProps> = ({
  telemetry,
  isAdmin,
  isHttpsHosted,
  onResetKwh,
  onGoToSettings,
  onOpenAdminLogin,
}) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const energy = telemetry.electrical.energy_kwh;
  const tariff = telemetry.billing.tariff_per_kwh;
  const cost = telemetry.billing.estimated_cost_idr;
  // Estimate 30-day projection from current instantaneous Active Power (W)
  const projectedMonthlyIdr = (telemetry.electrical.active_power_w / 1000) * 24 * 30 * tariff;

  const handleConfirm = async () => {
    setSubmitting(true);
    try {
      await onResetKwh();
      setModalOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/90 p-5 flex flex-col justify-between">
      <div>
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Calculator className="h-4 w-4 text-sky-400" />
            <h2 className="text-sm font-semibold text-slate-100">
              {isHttpsHosted
                ? 'Electricity Cost Summary'
                : 'Electricity Cost & Digital Energy Reset'}
            </h2>
          </div>
          <span className="text-xs text-slate-400">
            Uptime: {formatUptime(telemetry.uptime_sec)}
          </span>
        </div>

        <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-4">
          <div className="text-xs uppercase tracking-wider text-slate-400">
            Estimated Accumulated Cost
          </div>
          <div className="mt-1 text-3xl font-bold text-emerald-400 tabular-nums">
            {formatIdr(cost)}
          </div>
          <div className="mt-2 grid grid-cols-2 gap-3 text-xs text-slate-400 pt-2 border-t border-slate-800">
            <div>
              <span className="block text-slate-500">Tariff (NVS)</span>
              <span className="font-semibold text-slate-200">
                {formatIdr(tariff)} / kWh
              </span>
            </div>
            <div>
              <span className="block text-slate-500">30-Day Run Rate</span>
              <span className="font-semibold text-slate-200">
                {formatIdr(projectedMonthlyIdr)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {!isHttpsHosted ? (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          {isAdmin ? (
            <>
              <button
                type="button"
                onClick={onGoToSettings}
                className="px-3.5 py-2 rounded-lg border border-slate-700 bg-slate-800 text-xs font-semibold text-slate-200 hover:bg-slate-700"
              >
                Configure Tariff &amp; Alerts
              </button>
              <button
                type="button"
                onClick={() => setModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-rose-600/90 hover:bg-rose-500 text-xs font-semibold text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset kWh Counter
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onOpenAdminLogin}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-800 bg-slate-950 text-xs text-slate-400 hover:text-slate-200 hover:border-slate-700"
            >
              <Lock className="h-3.5 w-3.5 text-amber-400" />
              Mode Read-Only — Klik untuk masuk Admin (Reset kWh &amp; Settings)
            </button>
          )}
        </div>
      ) : (
        <p className="mt-3 text-xs text-slate-500">
          Pengaturan Tariff, Threshold Alert, Reset kWh, &amp; OTA dilakukan melalui Web Lokal ESP32.
        </p>
      )}

      <ResetConfirmModal
        open={modalOpen}
        currentEnergyKwh={energy}
        submitting={submitting}
        onCancel={() => setModalOpen(false)}
        onConfirm={handleConfirm}
      />
    </div>
  );
};
