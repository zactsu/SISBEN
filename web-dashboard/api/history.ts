// Vercel Serverless Function: GET /api/history?device_id=wattmeter-pzem-01&range=1h
// Keeps SUPABASE_URL & SUPABASE_KEY 100% private on the server (never exposed to browser or mobile bundle).

interface ApiRequest {
  method?: string;
  query?: Record<string, string | string[] | undefined>;
}

interface ApiResponse {
  setHeader: (name: string, value: string) => void;
  status: (code: number) => ApiResponse;
  json: (body: unknown) => void;
  end: () => void;
}

const ALLOWED_RANGES = new Set(['15m', '1h', '1d', '1w', '1mo', 'all']);

export default async function handler(req: ApiRequest, res: ApiResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const supabaseUrl = (process.env.SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
  const supabaseKey = (
    process.env.SUPABASE_KEY ??
    process.env.SUPABASE_ANON_KEY ??
    ''
  ).trim();

  if (!supabaseUrl || !supabaseKey) {
    res.status(503).json({
      error: 'History database belum dikonfigurasi di server Vercel (SUPABASE_URL & SUPABASE_KEY).',
    });
    return;
  }

  const rawDevice = req.query?.device_id;
  const rawRange = req.query?.range;
  const deviceId =
    (Array.isArray(rawDevice) ? rawDevice[0] : rawDevice)?.trim() || 'wattmeter-pzem-01';
  const rangeCandidate =
    (Array.isArray(rawRange) ? rawRange[0] : rawRange)?.trim().toLowerCase() || '1h';
  const range = ALLOWED_RANGES.has(rangeCandidate) ? rangeCandidate : '1h';

  try {
    const upstream = await fetch(`${supabaseUrl}/rest/v1/rpc/get_telemetry_history`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: supabaseKey,
        Authorization: `Bearer ${supabaseKey}`,
      },
      body: JSON.stringify({
        p_device_id: deviceId,
        p_range: range,
      }),
    });

    if (!upstream.ok) {
      res.status(upstream.status).json({
        error: `History query gagal (HTTP ${upstream.status})`,
      });
      return;
    }

    const rows: unknown = await upstream.json();
    res.status(200).json({ rows });
  } catch {
    res.status(502).json({ error: 'Gagal menghubungi database history.' });
  }
}
