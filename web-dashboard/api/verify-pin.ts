// Vercel Serverless Function: POST /api/verify-pin
// Verifies Admin PIN against server-only Vercel Environment Variable `ADMIN_PIN`,
// and optionally returns admin MQTT credentials (publish-capable) only after PIN passes.

import crypto from 'crypto';

interface ApiRequest {
  method?: string;
  body?: unknown;
}

interface ApiResponse {
  setHeader: (name: string, value: string) => void;
  status: (code: number) => ApiResponse;
  json: (body: unknown) => void;
  end: () => void;
}

function timingSafeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export default function handler(req: ApiRequest, res: ApiResponse) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }

  const expectedPin = (process.env.ADMIN_PIN ?? '').trim();
  if (!expectedPin) {
    res.status(503).json({
      ok: false,
      error: 'ADMIN_PIN belum diatur di Vercel Environment Variables.',
    });
    return;
  }

  let bodyObj: Record<string, unknown> = {};
  if (typeof req.body === 'string') {
    try {
      bodyObj = JSON.parse(req.body) as Record<string, unknown>;
    } catch {
      bodyObj = {};
    }
  } else if (req.body && typeof req.body === 'object') {
    bodyObj = req.body as Record<string, unknown>;
  }

  const submittedPin = String(bodyObj.pin ?? '').trim();
  if (!submittedPin) {
    res.status(400).json({ ok: false, error: 'PIN wajib diisi.' });
    return;
  }

  if (!timingSafeEquals(submittedPin, expectedPin)) {
    res.status(401).json({ ok: false, error: 'PIN Admin salah.' });
    return;
  }

  const mqttWsUrl = (process.env.MQTT_WS_URL ?? '').trim();
  const adminUser = (process.env.MQTT_ADMIN_USER ?? '').trim();
  const adminPass = (process.env.MQTT_ADMIN_PASS ?? '').trim();

  res.status(200).json({
    ok: true,
    adminMqtt:
      mqttWsUrl && adminUser
        ? {
            mqttWsUrl,
            mqttUsername: adminUser,
            mqttPassword: adminPass,
          }
        : null,
  });
}
