export type AlertState = 'NORMAL' | 'OVER_VOLTAGE' | 'OVER_CURRENT';

export interface ElectricalMetrics {
  voltage_v: number;
  current_a: number;
  active_power_w: number;
  apparent_power_va: number;
  reactive_power_var: number;
  power_factor: number;
  energy_kwh: number;
  frequency_hz: number;
}

export interface BillingMetrics {
  tariff_per_kwh: number;
  estimated_cost_idr: number;
}

export interface AlertStatus {
  status: AlertState;
  ble_connected: boolean;
  sensor_connected?: boolean;
  v_max?: number;
  i_max?: number;
}

export interface TelemetryPayload {
  device_id: string;
  uptime_sec: number;
  rssi: number;
  electrical: ElectricalMetrics;
  billing: BillingMetrics;
  alert_status: AlertStatus;
}

export interface DeviceSettings {
  device_id: string;
  wifi_ssid: string;
  wifi_connected: boolean;
  ap_mode: boolean;
  ip_address: string;
  mqtt_host: string;
  mqtt_port: number;
  tariff_per_kwh: number;
  v_max: number;
  i_max: number;
  offline_log_count: number;
}

export interface SettingsUpdateRequest {
  tariff_per_kwh?: number;
  v_max?: number;
  i_max?: number;
  wifi_ssid?: string;
  wifi_password?: string;
  mqtt_host?: string;
  mqtt_port?: number;
  mqtt_user?: string;
  mqtt_pass?: string;
}

export interface HistoryPoint {
  time: string;
  timestamp: number;
  voltage_v: number;
  current_a: number;
  active_power_w: number;
  apparent_power_va: number;
  reactive_power_var: number;
  estimated_cost_idr: number;
}

export type ConnectionMode = 'mqtt' | 'local' | 'demo';

export type HistoryRange = 'live' | '15m' | '1h' | '1d' | '1w' | '1mo' | 'all';

export interface SupabaseHistoryRow {
  bucket_time: string;
  avg_voltage_v: number;
  avg_current_a: number;
  avg_active_power_w: number;
  max_active_power_w: number;
  avg_apparent_power_va: number;
  avg_reactive_power_var: number;
  avg_power_factor: number;
  max_energy_kwh: number;
  max_cost_idr: number;
  sample_count: number;
}

export interface ConnectionConfig {
  mode: ConnectionMode;
  mqttWsUrl: string;
  mqttUsername: string;
  mqttPassword: string;
  deviceId: string;
  esp32Host: string;
}
