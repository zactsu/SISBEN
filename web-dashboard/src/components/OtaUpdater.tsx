import React, { useState } from 'react';
import { CheckCircle2, FileCode2, UploadCloud } from 'lucide-react';
import { uploadEsp32Firmware } from '../services/esp32Api';

interface OtaUpdaterProps {
  esp32Host: string;
}

export const OtaUpdater: React.FC<OtaUpdaterProps> = ({ esp32Host }) => {
  const [hostOverride, setHostOverride] = useState(esp32Host);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [progress, setProgress] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [isError, setIsError] = useState(false);

  const handleFilePick = (file: File | null) => {
    setStatusMsg(null);
    setIsError(false);
    setProgress(0);
    if (!file) {
      setSelectedFile(null);
      return;
    }
    if (!file.name.toLowerCase().endsWith('.bin')) {
      setSelectedFile(null);
      setIsError(true);
      setStatusMsg('Invalid file type. Only compiled ESP32 .bin firmware images are accepted.');
      return;
    }
    setSelectedFile(file);
  };

  const handleSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!selectedFile) return;

    setUploading(true);
    setIsError(false);
    setProgress(0);
    setStatusMsg('Uploading firmware binary to ESP32 /update...');

    try {
      const res = await uploadEsp32Firmware(hostOverride, selectedFile, setProgress);
      setStatusMsg(res.message);
    } catch (err) {
      setIsError(true);
      setStatusMsg(err instanceof Error ? err.message : 'OTA upload failed');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto rounded-xl border border-slate-800 bg-slate-900/90 p-6">
      <div className="flex items-center gap-3 mb-2">
        <div className="h-10 w-10 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-400">
          <UploadCloud className="h-5 w-5" />
        </div>
        <div>
          <h2 className="text-base font-semibold text-slate-100">
            Web OTA Firmware Updater (/update)
          </h2>
          <p className="text-xs text-slate-400">
            Flash compiled ESP32 <code>.bin</code> firmware wirelessly over your local network.
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="mt-5 space-y-4">
        <div>
          <label className="block text-xs text-slate-400 mb-1">
            Target ESP32 Host / Local IP
          </label>
          <input
            type="text"
            value={hostOverride}
            onChange={(e) => setHostOverride(e.target.value)}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
            placeholder="192.168.1.50 or wattmeter-pzem-01.local"
            required
          />
        </div>

        <label className="block cursor-pointer rounded-xl border-2 border-dashed border-slate-700 hover:border-sky-500/60 bg-slate-950/70 p-6 text-center transition">
          <input
            type="file"
            accept=".bin"
            className="hidden"
            onChange={(e) => handleFilePick(e.target.files?.[0] ?? null)}
          />
          <FileCode2 className="h-8 w-8 mx-auto text-slate-400 mb-2" />
          <p className="text-sm font-medium text-slate-200">
            {selectedFile ? selectedFile.name : 'Click to select compiled .bin firmware'}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {selectedFile
              ? `${(selectedFile.size / 1024).toFixed(1)} KB ready to flash`
              : 'Export from Arduino IDE (Sketch -> Export Compiled Binary) or PlatformIO'}
          </p>
        </label>

        {uploading || progress > 0 ? (
          <div>
            <div className="flex justify-between text-xs text-slate-400 mb-1">
              <span>Upload Progress</span>
              <span>{progress}%</span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-emerald-500 transition-all duration-150"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
        ) : null}

        {statusMsg ? (
          <div
            className={`flex items-center gap-2 rounded-lg border px-3 py-2.5 text-xs ${
              isError
                ? 'border-rose-500/40 bg-rose-950/40 text-rose-200'
                : 'border-emerald-500/40 bg-emerald-950/40 text-emerald-200'
            }`}
          >
            {!isError && progress === 100 ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : null}
            <span>{statusMsg}</span>
          </div>
        ) : null}

        <div className="flex items-center justify-between pt-2">
          <a
            href={`http://${hostOverride.replace(/^https?:\/\//, '')}/update`}
            target="_blank"
            rel="noreferrer"
            className="text-xs text-sky-400 hover:underline"
          >
            Open ESP32 built-in /update page directly
          </a>

          <button
            type="submit"
            disabled={!selectedFile || uploading}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white disabled:opacity-50"
          >
            <UploadCloud className="h-4 w-4" />
            {uploading ? 'Flashing...' : 'Upload & Flash Firmware'}
          </button>
        </div>
      </form>
    </div>
  );
};
