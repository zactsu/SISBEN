#ifndef CONFIG_H
#define CONFIG_H

#include <Arduino.h>

// ============================================================================
// Hardware Mapping (Pure Monitoring — UART2 Only)
// No push buttons, relays, actuators, or auxiliary GPIO pins are used.
// ============================================================================
#define PZEM_RX_PIN 18  // ESP32 RX2 <- PZEM-004T TX
#define PZEM_TX_PIN 19  // ESP32 TX2 -> PZEM-004T RX
#define SERIAL_BAUD 115200

// ============================================================================
// FreeRTOS, Timing & Watchdog Constants
// ============================================================================
#define SENSOR_READ_INTERVAL_MS 1000UL
#define TELEMETRY_INTERVAL_MS 3000UL  // Live MQTT & BLE update tiap 3 detik
#define WDT_TIMEOUT_SEC 30
#define WIFI_CONNECT_TIMEOUT_MS 20000UL
#define WIFI_RETRY_INTERVAL_MS 30000UL
#define MQTT_RETRY_INTERVAL_MS 5000UL

// ============================================================================
// Default Device, Wi-Fi AP Fallback & MQTT Settings
// ============================================================================
#define DEFAULT_DEVICE_ID "wattmeter-pzem-01"
#define AP_SSID "SmartWattMeter-Setup"
#define AP_PASS "12345678"

// Muat kredensial rahasia dari secrets.h (gitignored) jika tersedia
#if defined(__has_include)
  #if __has_include("secrets.h")
    #include "secrets.h"
  #endif
#endif

#ifndef DEFAULT_WIFI_SSID
  #define DEFAULT_WIFI_SSID ""
#endif
#ifndef DEFAULT_WIFI_PASS
  #define DEFAULT_WIFI_PASS ""
#endif

#ifndef DEFAULT_MQTT_HOST
  #define DEFAULT_MQTT_HOST ""
#endif
#ifndef DEFAULT_MQTT_PORT
  #define DEFAULT_MQTT_PORT 8883
#endif
#ifndef DEFAULT_MQTT_USER
  #define DEFAULT_MQTT_USER ""
#endif
#ifndef DEFAULT_MQTT_PASS
  #define DEFAULT_MQTT_PASS ""
#endif
#ifndef LOCAL_ADMIN_PIN
  #define LOCAL_ADMIN_PIN "123456"
#endif
#define DEFAULT_TARIFF_IDR 1444.70f
#define DEFAULT_V_MAX 240.0f
#define DEFAULT_I_MAX 16.0f

// ============================================================================
// Supabase Cloud History Storage (Opsional — isi di secrets.h, bukan di sini!)
// ============================================================================
#ifndef SUPABASE_URL
  #define SUPABASE_URL ""
#endif
#ifndef SUPABASE_ANON_KEY
  #define SUPABASE_ANON_KEY ""
#endif
#define SUPABASE_SAMPLE_INTERVAL_MS 5000UL  // Rekam sampel tiap 5 detik
#define SUPABASE_BATCH_SIZE 3               // Kirim 3 sampel sekaligus tiap 15 detik (anti-lag)

// ============================================================================
// Non-Volatile Storage (Preferences NVS) & LittleFS Paths
// ============================================================================
#define NVS_NAMESPACE "wattmeter"
#define LITTLEFS_INDEX_PATH "/index.html"
#define LITTLEFS_LOG_PATH "/offline_log.jsonl"
#define OFFLINE_LOG_MAX_BYTES 16384

// ============================================================================
// BLE GATT Configuration (Provisioning & Offline Telemetry)
// ============================================================================
#define BLE_DEVICE_NAME "SmartWattMeter"
#define BLE_SERVICE_UUID "4fafc201-1fb5-459e-8fcc-c5c9c331914b"
#define BLE_CHAR_TELEMETRY_UUID "beb5483e-36e1-4688-b7f5-ea07361b26a8"
#define BLE_CHAR_WIFI_PROV_UUID "1c95d5e3-d8f7-413a-bf3d-7a2e5d7be87e"
#define BLE_CHAR_SETTINGS_UUID "d8de624e-140f-4a22-8594-e2216b84a5f2"

// ============================================================================
// Shared Data Structures
// ============================================================================
struct DeviceSettings {
  char deviceId[32];
  char wifiSsid[64];
  char wifiPass[64];
  char mqttHost[64];
  uint16_t mqttPort;
  char mqttUser[64];
  char mqttPass[64];
  float tariffPerKwh;
  float vMax;
  float iMax;
};

struct MeterTelemetry {
  float voltageV;
  float currentA;
  float activePowerW;
  float apparentPowerVa;
  float reactivePowerVar;
  float powerFactor;
  float energyKwh;
  float frequencyHz;
  float estimatedCostIdr;
  uint32_t uptimeSec;
  int32_t rssi;
  bool sensorValid;
  bool bleConnected;
  char alertStatus[24];  // "NORMAL", "OVER_VOLTAGE", "OVER_CURRENT"
};

#endif  // CONFIG_H
