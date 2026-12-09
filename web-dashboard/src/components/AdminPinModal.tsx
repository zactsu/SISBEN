import React, { useState } from 'react';
import { Lock, ShieldCheck } from 'lucide-react';

export interface AdminMqttCredentials {
  mqttWsUrl: string;
  mqttUsername: string;
  mqttPassword: string;
}

interface AdminPinModalProps {
  open: boolean;
  onCancel: () => void;
  onUnlocked: (adminMqtt: AdminMqttCredentials | null) => void;
}

export const AdminPinModal: React.FC<AdminPinModalProps> = ({
  open,
  onCancel,
  onUnlocked,
}) => {
  const [pin, setPin] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!pin.trim()) return;

    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/verify-pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: pin.trim() }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        adminMqtt?: AdminMqttCredentials | null;
      };
      if (res.ok && data.ok) {
        setPin('');
        onUnlocked(data.adminMqtt ?? null);
      } else {
        setErrorMsg(data.error ?? 'PIN Admin salah.');
      }
    } catch {
      setErrorMsg('Gagal menghubungi server verifikasi PIN (/api/verify-pin).');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-pin-title"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl space-y-4"
      >
        <div className="flex items-start gap-3">
          <div className="h-10 w-10 rounded-xl bg-sky-500/15 border border-sky-500/40 flex items-center justify-center text-sky-400 shrink-0">
            <Lock className="h-5 w-5" />
          </div>
          <div>
            <h3 id="admin-pin-title" className="text-base font-semibold text-slate-100">
              Admin Access Required
            </h3>
            <p className="mt-1 text-xs text-slate-400">
              Masukkan PIN Admin untuk membuka Settings, Web OTA, dan Reset kWh.
            </p>
          </div>
        </div>

        <div>
          <input
            type="password"
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            placeholder="Masukkan PIN Admin"
            autoFocus
            required
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 tracking-widest"
          />
        </div>

        {errorMsg ? (
          <div className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200">
            {errorMsg}
          </div>
        ) : null}

        <div className="flex items-center justify-end gap-2.5 pt-1">
          <button
            type="button"
            disabled={submitting}
            onClick={() => {
              setPin('');
              setErrorMsg(null);
              onCancel();
            }}
            className="px-3.5 py-2 rounded-lg border border-slate-700 bg-slate-800 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-600 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
          >
            <ShieldCheck className="h-4 w-4" />
            {submitting ? 'Memeriksa...' : 'Buka Kunci'}
          </button>
        </div>
      </form>
    </div>
  );
};
