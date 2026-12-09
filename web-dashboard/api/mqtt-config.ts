// Vercel Serverless Function: GET /api/mqtt-config
// Returns read-only viewer MQTT WebSocket credentials so every new browser/phone
// automatically receives live 10-second telemetry without manual setup,
// while EMQX Authorization ACL blocks the viewer account from publishing commands.

interface ApiRequest {
  method?: string;
}

interface ApiResponse {
  setHeader: (name: string, value: string) => void;
  status: (code: number) => ApiResponse;
  json: (body: unknown) => void;
  end: () => void;
}

export default function handler(req: ApiRequest, res: ApiResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  if (req.method !== 'GET') {
    res.status(405).json({ configured: false, error: 'Method not allowed' });
    return;
  }

  const mqttWsUrl = (process.env.MQTT_WS_URL ?? '').trim();
  const mqttUsername = (process.env.MQTT_VIEWER_USER ?? '').trim();
  const mqttPassword = (process.env.MQTT_VIEWER_PASS ?? '').trim();
  const deviceId = (process.env.MQTT_DEVICE_ID ?? 'wattmeter-pzem-01').trim();

  if (!mqttWsUrl) {
    res.status(200).json({ configured: false });
    return;
  }

  res.status(200).json({
    configured: true,
    mqttWsUrl,
    mqttUsername,
    mqttPassword,
    deviceId,
  });
}
