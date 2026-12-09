/*
 * Smart Watt Meter Online (PZEM-004T v4.0) — Pure Monitoring Edition
 * Target: ESP32 DevKit V1
 * Architecture:
 *   - Pure Monitoring Only: UART2 (RX=16, TX=17) for PZEM-004T v4.0.
 *   - Zero external buttons, zero relays, zero actuators, zero external APIs, zero ESP-NOW.
 *   - FreeRTOS Dual-Core:
 *       Core 1: TaskSensorRead (1000 ms PZEM polling, S & Q math, alert eval, WDT reset)
 *       Core 0: TaskNetworkService (Wi-Fi Modem Sleep, 10000 ms MQTT & BLE Notify, AP/BLE fallback, OTA, WDT reset)
 *   - Hardware Task Watchdog Timer: 30 seconds.
 *   - Storage: Preferences (NVS) & LittleFS (index.html + offline JSONL ring-buffer).
 */

#include <Arduino.h>
#include <math.h>
#include <time.h>
#include <PZEM004Tv30.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <DNSServer.h>
#include <ESPmDNS.h>
#include <Update.h>
#include <ArduinoOTA.h>
#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <BLE2902.h>
#include <ESPAsyncWebServer.h>
#include <AsyncTCP.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <Preferences.h>
#include <LittleFS.h>
#include <esp_task_wdt.h>
#include <esp_bt.h>

#include "config.h"
#include "html_page.h"

// ============================================================================
// Global Hardware & Service Instances
// ============================================================================
PZEM004Tv30 pzem(Serial2, PZEM_RX_PIN, PZEM_TX_PIN);
AsyncWebServer server(80);
DNSServer dnsServer;
WiFiClient wifiClient;
WiFiClientSecure mqttTlsClient;
PubSubClient mqttClient(wifiClient);
Preferences preferences;

// ============================================================================
// FreeRTOS Synchronization & Shared State
// ============================================================================
SemaphoreHandle_t xMutex = NULL;
TaskHandle_t taskSensorHandle = NULL;
TaskHandle_t taskNetworkHandle = NULL;

DeviceSettings g_settings;
MeterTelemetry g_meter;

volatile bool g_resetKwhRequested = false;
volatile bool g_bleConnected = false;
volatile bool g_bleAdvertising = false;
volatile bool g_wifiConfigDirty = false;
volatile bool g_settingsDirty = false;
volatile bool g_rebootPending = false;
uint32_t g_rebootAtMs = 0;

// BLE GATT Pointers
BLEServer* g_bleServer = NULL;
BLECharacteristic* g_telemetryChar = NULL;
BLECharacteristic* g_wifiProvChar = NULL;
BLECharacteristic* g_settingsChar = NULL;

// Network & Offline Log State
bool g_apModeActive = false;
bool g_otaStarted = false;
bool g_ntpStarted = false;
bool g_bleInitialized = false;
bool g_wifiConnecting = false;
bool g_wifiFallbackLocked = false;
uint32_t g_wifiConnectStartMs = 0;
uint32_t g_lastMqttAttemptMs = 0;
uint32_t g_lastTelemetryMs = 0;
uint32_t g_lastSupabaseSampleMs = 0;
uint32_t g_offlineLogCount = 0;
uint8_t g_offlineSkipCounter = 0;

struct SupabaseSample {
  MeterTelemetry meter;
  float tariffPerKwh;
  time_t epochSec;
};

SupabaseSample g_sbBatch[SUPABASE_BATCH_SIZE];
uint8_t g_sbBatchCount = 0;

// ============================================================================
// Forward Declarations (Arduino IDE & PlatformIO Compatibility)
// ============================================================================
void initWatchdog();
void loadSettingsFromNvs();
void saveSettingsToNvs(const DeviceSettings& s);
void initLittleFS();
uint32_t countOfflineLogs();
void appendOfflineLog(const String& jsonLine);
void flushOneOfflineLogIfReady();
String buildTelemetryJson();
String buildSettingsJson();
bool applySettingsJson(const String& payload, bool& wifiChangedOut);
void setupWiFi();
void maintainWiFi();
void startApAndBleFallback();
void setupBLE();
void startBleAdvertisingIfNeeded();
void setupMQTT();
void maintainMQTT();
void mqttCallback(char* topic, byte* payload, unsigned int length);
void setupWebServer();
void setupArduinoOTA();
void syncTelemetryToSupabase();
void TaskSensorRead(void* pvParameters);
void TaskNetworkService(void* pvParameters);

// ============================================================================
// BLE GATT Callbacks (Keep Light — Defer Heavy NVS/WiFi Work to Core 0 Loop)
// ============================================================================
class WattServerCallbacks : public BLEServerCallbacks {
  void onConnect(BLEServer* pServer) override {
    (void)pServer;
    g_bleConnected = true;
    g_bleAdvertising = false;
  }

  void onDisconnect(BLEServer* pServer) override {
    g_bleConnected = false;
    g_bleAdvertising = false;
    if (pServer != NULL) {
      BLEDevice::startAdvertising();
      g_bleAdvertising = true;
    }
  }
};

class WifiProvCallbacks : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic* pCharacteristic) override {
    String rawVal(pCharacteristic->getValue().c_str());
    rawVal.trim();
    if (rawVal.length() == 0) {
      return;
    }
    bool wifiChanged = false;
    if (applySettingsJson(rawVal, wifiChanged)) {
      g_settingsDirty = true;
      if (wifiChanged) {
        g_wifiConfigDirty = true;
      }
    }
  }
};

class SettingsCmdCallbacks : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic* pCharacteristic) override {
    String rawVal(pCharacteristic->getValue().c_str());
    rawVal.trim();
    if (rawVal.length() == 0) {
      return;
    }

    JsonDocument doc;
    DeserializationError err = deserializeJson(doc, rawVal);
    if (err) {
      return;
    }

    const char* action = doc["action"] | "";
    if (strcmp(action, "reset_kwh") == 0) {
      g_resetKwhRequested = true;
      return;
    }

    bool wifiChanged = false;
    if (applySettingsJson(rawVal, wifiChanged)) {
      g_settingsDirty = true;
      if (wifiChanged) {
        g_wifiConfigDirty = true;
      }
    }
  }
};

// ============================================================================
// Watchdog Initialization (ESP32 Arduino Core 2.x & 3.x Compatible)
// ============================================================================
void initWatchdog() {
#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
  esp_task_wdt_config_t wdtConfig = {
    .timeout_ms = WDT_TIMEOUT_SEC * 1000,
    .idle_core_mask = 0,
    .trigger_panic = true
  };
  esp_err_t err = esp_task_wdt_reconfigure(&wdtConfig);
  if (err != ESP_OK) {
    esp_task_wdt_init(&wdtConfig);
  }
#else
  esp_task_wdt_init(WDT_TIMEOUT_SEC, true);
#endif
}

// ============================================================================
// Preferences (NVS) Persistence
// ============================================================================
void loadSettingsFromNvs() {
  preferences.begin(NVS_NAMESPACE, true);
  String devId = preferences.getString("device_id", DEFAULT_DEVICE_ID);
  String ssid = preferences.getString("wifi_ssid", DEFAULT_WIFI_SSID);
  String pass = preferences.getString("wifi_pass", DEFAULT_WIFI_PASS);
  if (ssid.length() == 0 && strlen(DEFAULT_WIFI_SSID) > 0) {
    ssid = DEFAULT_WIFI_SSID;
    pass = DEFAULT_WIFI_PASS;
  }
  // MQTT broker is locked to firmware (secrets.h / OTA-only) and cannot be altered via web/BLE/MQTT
  String mqttHost = DEFAULT_MQTT_HOST;
  uint16_t mqttPort = DEFAULT_MQTT_PORT;
  String mqttUser = DEFAULT_MQTT_USER;
  String mqttPass = DEFAULT_MQTT_PASS;
  float tariff = preferences.getFloat("tariff", DEFAULT_TARIFF_IDR);
  float vMax = preferences.getFloat("v_max", DEFAULT_V_MAX);
  float iMax = preferences.getFloat("i_max", DEFAULT_I_MAX);
  preferences.end();

  if (xSemaphoreTake(xMutex, portMAX_DELAY) == pdTRUE) {
    strlcpy(g_settings.deviceId, devId.c_str(), sizeof(g_settings.deviceId));
    strlcpy(g_settings.wifiSsid, ssid.c_str(), sizeof(g_settings.wifiSsid));
    strlcpy(g_settings.wifiPass, pass.c_str(), sizeof(g_settings.wifiPass));
    strlcpy(g_settings.mqttHost, mqttHost.c_str(), sizeof(g_settings.mqttHost));
    g_settings.mqttPort = (mqttPort > 0) ? mqttPort : DEFAULT_MQTT_PORT;
    strlcpy(g_settings.mqttUser, mqttUser.c_str(), sizeof(g_settings.mqttUser));
    strlcpy(g_settings.mqttPass, mqttPass.c_str(), sizeof(g_settings.mqttPass));
    g_settings.tariffPerKwh = (tariff >= 0.0f) ? tariff : DEFAULT_TARIFF_IDR;
    g_settings.vMax = (vMax >= 100.0f) ? vMax : DEFAULT_V_MAX;
    g_settings.iMax = (iMax >= 0.5f) ? iMax : DEFAULT_I_MAX;
    xSemaphoreGive(xMutex);
  }
}

void saveSettingsToNvs(const DeviceSettings& s) {
  preferences.begin(NVS_NAMESPACE, false);
  preferences.putString("device_id", s.deviceId);
  preferences.putString("wifi_ssid", s.wifiSsid);
  preferences.putString("wifi_pass", s.wifiPass);
  preferences.putString("mqtt_host", s.mqttHost);
  preferences.putUShort("mqtt_port", s.mqttPort);
  preferences.putString("mqtt_user", s.mqttUser);
  preferences.putString("mqtt_pass", s.mqttPass);
  preferences.putFloat("tariff", s.tariffPerKwh);
  preferences.putFloat("v_max", s.vMax);
  preferences.putFloat("i_max", s.iMax);
  preferences.end();
}

// ============================================================================
// LittleFS Web Assets & Offline Telemetry Ring-Buffer
// ============================================================================
void initLittleFS() {
  if (!LittleFS.begin(true)) {
    Serial.println(F("[LittleFS] Mount failed"));
    return;
  }

  File f = LittleFS.open(LITTLEFS_INDEX_PATH, "w");
  if (f) {
    f.print(FPSTR(HTML_INDEX_PAGE));
    f.close();
  }

  g_offlineLogCount = countOfflineLogs();
  Serial.printf("[LittleFS] Ready. Buffered offline records: %lu\n", (unsigned long)g_offlineLogCount);
}

uint32_t countOfflineLogs() {
  if (!LittleFS.exists(LITTLEFS_LOG_PATH)) {
    return 0;
  }
  File f = LittleFS.open(LITTLEFS_LOG_PATH, "r");
  if (!f) {
    return 0;
  }
  uint32_t lines = 0;
  while (f.available()) {
    if (f.read() == '\n') {
      lines++;
    }
  }
  f.close();
  return lines;
}

void appendOfflineLog(const String& jsonLine) {
  if (jsonLine.length() < 10) {
    return;  // Avoid storing empty/invalid JSON
  }

  if (LittleFS.exists(LITTLEFS_LOG_PATH)) {
    File check = LittleFS.open(LITTLEFS_LOG_PATH, "r");
    if (check) {
      size_t currentSize = check.size();
      check.close();
      if (currentSize >= OFFLINE_LOG_MAX_BYTES) {
        // Stream-copy newest half in 256-byte chunks (zero large heap allocation)
        File src = LittleFS.open(LITTLEFS_LOG_PATH, "r");
        File dst = LittleFS.open("/offline_log.tmp", "w");
        if (src && dst) {
          src.seek(currentSize / 2, SeekSet);
          while (src.available() && src.read() != '\n') {
            // Align to next line boundary
          }
          uint8_t buf[256];
          while (src.available()) {
            size_t n = src.read(buf, sizeof(buf));
            if (n > 0) dst.write(buf, n);
          }
          src.close();
          dst.close();
          LittleFS.remove(LITTLEFS_LOG_PATH);
          LittleFS.rename("/offline_log.tmp", LITTLEFS_LOG_PATH);
          g_offlineLogCount = countOfflineLogs();
        } else {
          if (src) src.close();
          if (dst) dst.close();
          LittleFS.remove(LITTLEFS_LOG_PATH);
          g_offlineLogCount = 0;
        }
      }
    }
  }

  File f = LittleFS.open(LITTLEFS_LOG_PATH, "a");
  if (f) {
    f.println(jsonLine);
    f.close();
    g_offlineLogCount++;
  }
}

void flushOneOfflineLogIfReady() {
  if (g_offlineLogCount == 0 || !mqttClient.connected() || !LittleFS.exists(LITTLEFS_LOG_PATH)) {
    return;
  }

  File f = LittleFS.open(LITTLEFS_LOG_PATH, "r");
  if (!f || f.size() == 0) {
    if (f) f.close();
    g_offlineLogCount = 0;
    return;
  }

  String firstLine = f.readStringUntil('\n');
  firstLine.trim();

  char devId[32];
  if (xSemaphoreTake(xMutex, pdMS_TO_TICKS(50)) == pdTRUE) {
    strlcpy(devId, g_settings.deviceId, sizeof(devId));
    xSemaphoreGive(xMutex);
  } else {
    strlcpy(devId, DEFAULT_DEVICE_ID, sizeof(devId));
  }

  String topic = String("smartmeter/") + devId + "/telemetry";
  bool published = (firstLine.length() > 0 && mqttClient.publish(topic.c_str(), firstLine.c_str()));
  if (published) {
    if (f.available()) {
      File out = LittleFS.open("/offline_log.tmp", "w");
      if (out) {
        uint8_t buf[256];
        while (f.available()) {
          size_t n = f.read(buf, sizeof(buf));
          if (n > 0) out.write(buf, n);
        }
        out.close();
      }
      f.close();
      LittleFS.remove(LITTLEFS_LOG_PATH);
      LittleFS.rename("/offline_log.tmp", LITTLEFS_LOG_PATH);
    } else {
      f.close();
      LittleFS.remove(LITTLEFS_LOG_PATH);
    }
    if (g_offlineLogCount > 0) g_offlineLogCount--;
  } else {
    f.close();
  }
}

// ============================================================================
// JSON Builders & Parsers (PRD Section 3.2 Schema)
// ============================================================================
String buildTelemetryJson() {
  MeterTelemetry snap;
  DeviceSettings cfg;

  if (xSemaphoreTake(xMutex, pdMS_TO_TICKS(100)) == pdTRUE) {
    snap = g_meter;
    cfg = g_settings;
    xSemaphoreGive(xMutex);
  } else {
    memset(&snap, 0, sizeof(snap));
    strlcpy(snap.alertStatus, "NORMAL", sizeof(snap.alertStatus));
    strlcpy(cfg.deviceId, DEFAULT_DEVICE_ID, sizeof(cfg.deviceId));
    cfg.tariffPerKwh = DEFAULT_TARIFF_IDR;
  }

  JsonDocument doc;
  doc["device_id"] = cfg.deviceId;
  doc["uptime_sec"] = snap.uptimeSec;
  doc["rssi"] = snap.rssi;

  JsonObject electrical = doc["electrical"].to<JsonObject>();
  electrical["voltage_v"] = roundf(snap.voltageV * 10.0f) / 10.0f;
  electrical["current_a"] = roundf(snap.currentA * 100.0f) / 100.0f;
  electrical["active_power_w"] = roundf(snap.activePowerW * 10.0f) / 10.0f;
  electrical["apparent_power_va"] = roundf(snap.apparentPowerVa * 100.0f) / 100.0f;
  electrical["reactive_power_var"] = roundf(snap.reactivePowerVar * 100.0f) / 100.0f;
  electrical["power_factor"] = roundf(snap.powerFactor * 100.0f) / 100.0f;
  electrical["energy_kwh"] = roundf(snap.energyKwh * 1000.0f) / 1000.0f;
  electrical["frequency_hz"] = roundf(snap.frequencyHz * 10.0f) / 10.0f;

  JsonObject billing = doc["billing"].to<JsonObject>();
  billing["tariff_per_kwh"] = roundf(cfg.tariffPerKwh * 100.0f) / 100.0f;
  billing["estimated_cost_idr"] = roundf(snap.estimatedCostIdr * 100.0f) / 100.0f;

  JsonObject alert = doc["alert_status"].to<JsonObject>();
  alert["status"] = snap.alertStatus;
  alert["ble_connected"] = g_bleConnected;
  alert["sensor_connected"] = snap.sensorValid;
  alert["v_max"] = roundf(cfg.vMax * 10.0f) / 10.0f;
  alert["i_max"] = roundf(cfg.iMax * 10.0f) / 10.0f;

  String out;
  serializeJson(doc, out);
  return out;
}

String buildSettingsJson() {
  DeviceSettings cfg;
  if (xSemaphoreTake(xMutex, pdMS_TO_TICKS(100)) == pdTRUE) {
    cfg = g_settings;
    xSemaphoreGive(xMutex);
  } else {
    strlcpy(cfg.deviceId, DEFAULT_DEVICE_ID, sizeof(cfg.deviceId));
    cfg.wifiSsid[0] = '\0';
    strlcpy(cfg.mqttHost, DEFAULT_MQTT_HOST, sizeof(cfg.mqttHost));
    cfg.mqttPort = DEFAULT_MQTT_PORT;
    cfg.tariffPerKwh = DEFAULT_TARIFF_IDR;
    cfg.vMax = DEFAULT_V_MAX;
    cfg.iMax = DEFAULT_I_MAX;
  }

  JsonDocument doc;
  doc["device_id"] = cfg.deviceId;
  doc["wifi_ssid"] = cfg.wifiSsid;
  doc["wifi_connected"] = (WiFi.status() == WL_CONNECTED);
  doc["ap_mode"] = g_apModeActive;
  doc["ip_address"] = (WiFi.status() == WL_CONNECTED)
                          ? WiFi.localIP().toString()
                          : WiFi.softAPIP().toString();
  doc["mqtt_host"] = cfg.mqttHost;
  doc["mqtt_port"] = cfg.mqttPort;
  doc["tariff_per_kwh"] = roundf(cfg.tariffPerKwh * 100.0f) / 100.0f;
  doc["v_max"] = roundf(cfg.vMax * 10.0f) / 10.0f;
  doc["i_max"] = roundf(cfg.iMax * 10.0f) / 10.0f;
  doc["offline_log_count"] = g_offlineLogCount;

  String out;
  serializeJson(doc, out);
  return out;
}

bool applySettingsJson(const String& payload, bool& wifiChangedOut) {
  wifiChangedOut = false;
  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, payload);
  if (err) {
    return false;
  }

  bool changed = false;
  if (xSemaphoreTake(xMutex, pdMS_TO_TICKS(200)) == pdTRUE) {
    if (!doc["device_id"].isNull()) {
      const char* v = doc["device_id"] | "";
      if (strlen(v) > 0) {
        strlcpy(g_settings.deviceId, v, sizeof(g_settings.deviceId));
        changed = true;
      }
    }
    bool ssidChanged = false;
    if (!doc["wifi_ssid"].isNull()) {
      const char* ssid = doc["wifi_ssid"] | "";
      if (strlen(ssid) > 0 && strcmp(g_settings.wifiSsid, ssid) != 0) {
        strlcpy(g_settings.wifiSsid, ssid, sizeof(g_settings.wifiSsid));
        ssidChanged = true;
        wifiChangedOut = true;
        changed = true;
      }
    }
    if (!doc["wifi_password"].isNull()) {
      const char* pass = doc["wifi_password"] | "";
      // Never wipe existing Wi-Fi password when blank unless user switched to a new SSID
      if (strlen(pass) > 0 || ssidChanged) {
        if (strcmp(g_settings.wifiPass, pass) != 0) {
          strlcpy(g_settings.wifiPass, pass, sizeof(g_settings.wifiPass));
          wifiChangedOut = true;
          changed = true;
        }
      }
    }
    // MQTT broker credentials are intentionally ignored here (OTA / firmware-only)
    if (!doc["tariff_per_kwh"].isNull()) {
      float tariff = doc["tariff_per_kwh"] | DEFAULT_TARIFF_IDR;
      if (tariff >= 0.0f) {
        g_settings.tariffPerKwh = tariff;
        changed = true;
      }
    }
    if (!doc["v_max"].isNull()) {
      float vMax = doc["v_max"] | DEFAULT_V_MAX;
      if (vMax >= 100.0f) {
        g_settings.vMax = vMax;
        changed = true;
      }
    }
    if (!doc["i_max"].isNull()) {
      float iMax = doc["i_max"] | DEFAULT_I_MAX;
      if (iMax >= 0.5f) {
        g_settings.iMax = iMax;
        changed = true;
      }
    }
    xSemaphoreGive(xMutex);
  }
  return changed;
}

// ============================================================================
// Wi-Fi STA + AP Fallback + Modem Sleep
// ============================================================================
void startApAndBleFallback() {
  if (!g_apModeActive) {
    // Stop any ongoing STA scan/reconnect so ESP32 AP stays 100% stable
    WiFi.disconnect(true, false);
    WiFi.setSleep(false);  // Keep 2.4GHz radio responsive for SoftAP DHCP & HTTP
    WiFi.mode(WIFI_AP);
    WiFi.setTxPower(WIFI_POWER_15dBm);  // Stable TX power, avoids USB brownout / AP drops
    IPAddress apIp(192, 168, 4, 1);
    IPAddress apSubnet(255, 255, 255, 0);
    IPAddress dhcpStart(192, 168, 4, 10);
    // 4-arg softAPConfig avoids Arduino-ESP32 2.0.x INADDR_NONE DHCP bug & lease collisions
    WiFi.softAPConfig(apIp, apIp, apSubnet, dhcpStart);
    WiFi.softAP(AP_SSID, AP_PASS, 1, 0, 4);
    delay(300);  // Allow lwIP DHCP server to bind before clients associate

    g_apModeActive = true;
    Serial.printf("[WiFi] AP Fallback active: %s (IP: %s, freeHeap=%u)\n",
                  AP_SSID, WiFi.softAPIP().toString().c_str(),
                  (unsigned int)ESP.getFreeHeap());
    Serial.println(F("[WiFi] Open http://192.168.4.1 in browser after connecting to SmartWattMeter-Setup"));
  }
  // Note: Bluedroid BLE & wildcard DNSServer are intentionally kept off during SoftAP
  // to prevent lwIP ENOMEM (errno 12) and 2.4GHz radio drops on single-radio ESP32.
}

void setupWiFi() {
  WiFi.onEvent([](WiFiEvent_t event, WiFiEventInfo_t info) {
    if (event == ARDUINO_EVENT_WIFI_AP_STACONNECTED) {
      Serial.println(F("[WiFi-AP] Client connected to SmartWattMeter-Setup"));
    } else if (event == ARDUINO_EVENT_WIFI_AP_STAIPASSIGNED) {
      IPAddress assignedIp(info.wifi_ap_staipassigned.ip.addr);
      Serial.printf("[WiFi-AP] DHCP IP assigned: %s\n", assignedIp.toString().c_str());
    }
  });

  DeviceSettings cfg;
  if (xSemaphoreTake(xMutex, pdMS_TO_TICKS(100)) == pdTRUE) {
    cfg = g_settings;
    xSemaphoreGive(xMutex);
  }

  WiFi.persistent(false);
  WiFi.setAutoReconnect(true);

  if (strlen(cfg.wifiSsid) == 0) {
    Serial.println(F("[WiFi] No SSID stored in NVS — starting AP + BLE Provisioning."));
    g_wifiFallbackLocked = true;
    startApAndBleFallback();
    return;
  }

  WiFi.mode(WIFI_STA);
  WiFi.setSleep(true);  // Modem Sleep for STA power efficiency
  WiFi.begin(cfg.wifiSsid, cfg.wifiPass);

  uint32_t startMs = millis();
  Serial.printf("[WiFi] Connecting to %s", cfg.wifiSsid);
  while (WiFi.status() != WL_CONNECTED && (millis() - startMs) < WIFI_CONNECT_TIMEOUT_MS) {
    delay(250);
    Serial.print('.');
    esp_task_wdt_reset();
  }
  Serial.println();

  if (WiFi.status() == WL_CONNECTED) {
    g_apModeActive = false;
    g_wifiConnecting = false;
    g_wifiFallbackLocked = false;
    WiFi.setSleep(true);
    Serial.printf("[WiFi] Connected! IP: %s, RSSI: %d dBm\n",
                  WiFi.localIP().toString().c_str(), WiFi.RSSI());
    if (MDNS.begin(cfg.deviceId)) {
      MDNS.addService("http", "tcp", 80);
    }
  } else {
    Serial.println(F("[WiFi] SSID not found / wrong password (timeout 20s) — returning to ESP32 AP mode."));
    g_wifiConnecting = false;
    g_wifiFallbackLocked = true;
    startApAndBleFallback();
  }
}

void maintainWiFi() {
  // 1. User submitted new Wi-Fi credentials via Local Webserver or BLE
  if (g_wifiConfigDirty) {
    g_wifiConfigDirty = false;
    DeviceSettings cfg;
    if (xSemaphoreTake(xMutex, pdMS_TO_TICKS(100)) == pdTRUE) {
      cfg = g_settings;
      xSemaphoreGive(xMutex);
    }
    if (strlen(cfg.wifiSsid) > 0) {
      if (g_apModeActive) {
        dnsServer.stop();
        WiFi.softAPdisconnect(true);
        g_apModeActive = false;
      }
      WiFi.disconnect(true, false);
      WiFi.mode(WIFI_STA);
      WiFi.setSleep(true);
      WiFi.begin(cfg.wifiSsid, cfg.wifiPass);
      g_wifiConnecting = true;
      g_wifiFallbackLocked = false;
      g_wifiConnectStartMs = millis();
      Serial.printf("[WiFi] Trying newly provisioned SSID: %s (timeout %lus)...\n",
                    cfg.wifiSsid, (unsigned long)(WIFI_CONNECT_TIMEOUT_MS / 1000UL));
    }
    return;
  }

  // 2. Currently connected to target Wi-Fi STA
  if (WiFi.status() == WL_CONNECTED) {
    if (g_wifiConnecting) {
      g_wifiConnecting = false;
      g_wifiFallbackLocked = false;
      DeviceSettings cfg;
      if (xSemaphoreTake(xMutex, pdMS_TO_TICKS(50)) == pdTRUE) {
        cfg = g_settings;
        xSemaphoreGive(xMutex);
      }
      Serial.printf("[WiFi] Connected! IP: %s, RSSI: %d dBm\n",
                    WiFi.localIP().toString().c_str(), WiFi.RSSI());
      if (MDNS.begin(cfg.deviceId)) {
        MDNS.addService("http", "tcp", 80);
      }
    }
    if (g_apModeActive) {
      dnsServer.stop();
      WiFi.softAPdisconnect(true);
      WiFi.mode(WIFI_STA);
      WiFi.setSleep(true);
      g_apModeActive = false;
      Serial.printf("[WiFi] STA restored (%s) — AP fallback stopped.\n",
                    WiFi.localIP().toString().c_str());
      if (g_bleInitialized && !g_rebootPending) {
        // Reboot cleanly into Online Mode so Bluedroid's ~70KB DRAM is reclaimed for TLS
        Serial.println(F("[System] Wi-Fi provisioned — rebooting cleanly to free BLE RAM for TLS..."));
        g_rebootAtMs = millis() + 1500;
        g_rebootPending = true;
      }
    }
    if (!g_otaStarted) {
      setupArduinoOTA();
      g_otaStarted = true;
    }
    if (!g_ntpStarted) {
      configTime(0, 0, "pool.ntp.org", "time.google.com");
      g_ntpStarted = true;
    }
    return;
  }

  // 3. Currently attempting STA connection — wait up to WIFI_CONNECT_TIMEOUT_MS (20s)
  if (g_wifiConnecting) {
    if ((millis() - g_wifiConnectStartMs) >= WIFI_CONNECT_TIMEOUT_MS) {
      Serial.println(F("[WiFi] Connection timeout (20s) — stopping search & returning to ESP32 AP mode."));
      g_wifiConnecting = false;
      g_wifiFallbackLocked = true;
      startApAndBleFallback();
    }
    return;
  }

  // 4. Already in AP Fallback mode (stopped searching)
  if (g_wifiFallbackLocked) {
    startApAndBleFallback();
    return;
  }

  // 5. Previously connected STA dropped unexpectedly — try reconnecting for 20s before AP fallback
  DeviceSettings cfg;
  if (xSemaphoreTake(xMutex, pdMS_TO_TICKS(50)) == pdTRUE) {
    cfg = g_settings;
    xSemaphoreGive(xMutex);
  }
  if (strlen(cfg.wifiSsid) > 0) {
    Serial.printf("[WiFi] Connection lost — retrying %s for %lus before AP fallback...\n",
                  cfg.wifiSsid, (unsigned long)(WIFI_CONNECT_TIMEOUT_MS / 1000UL));
    WiFi.begin(cfg.wifiSsid, cfg.wifiPass);
    WiFi.setSleep(true);
    g_wifiConnecting = true;
    g_wifiConnectStartMs = millis();
  } else {
    g_wifiFallbackLocked = true;
    startApAndBleFallback();
  }
}

// ============================================================================
// BLE GATT Server & Automatic Advertising
// ============================================================================
void startBleAdvertisingIfNeeded() {
  if (!g_bleConnected && !g_bleAdvertising && g_bleServer != NULL) {
    BLEDevice::startAdvertising();
    g_bleAdvertising = true;
  }
}

void setupBLE() {
  if (g_bleInitialized) {
    return;
  }
  g_bleInitialized = true;
  esp_bt_controller_mem_release(ESP_BT_MODE_CLASSIC_BT);
  BLEDevice::init(BLE_DEVICE_NAME);
  BLEDevice::setMTU(517);

  g_bleServer = BLEDevice::createServer();
  g_bleServer->setCallbacks(new WattServerCallbacks());

  BLEService* service = g_bleServer->createService(BLE_SERVICE_UUID);

  g_telemetryChar = service->createCharacteristic(
      BLE_CHAR_TELEMETRY_UUID,
      BLECharacteristic::PROPERTY_READ | BLECharacteristic::PROPERTY_NOTIFY);
  g_telemetryChar->addDescriptor(new BLE2902());

  g_wifiProvChar = service->createCharacteristic(
      BLE_CHAR_WIFI_PROV_UUID,
      BLECharacteristic::PROPERTY_WRITE);
  g_wifiProvChar->setCallbacks(new WifiProvCallbacks());

  g_settingsChar = service->createCharacteristic(
      BLE_CHAR_SETTINGS_UUID,
      BLECharacteristic::PROPERTY_READ | BLECharacteristic::PROPERTY_WRITE);
  g_settingsChar->setCallbacks(new SettingsCmdCallbacks());

  String initSettings = buildSettingsJson();
  g_settingsChar->setValue(initSettings.c_str());
  String initTelem = buildTelemetryJson();
  g_telemetryChar->setValue(initTelem.c_str());

  service->start();

  BLEAdvertising* advertising = BLEDevice::getAdvertising();
  advertising->addServiceUUID(BLE_SERVICE_UUID);
  advertising->setScanResponse(true);
  advertising->setMinPreferred(0x06);
  advertising->setMinPreferred(0x12);
  // 200-400ms advertising interval prevents radio starvation of SoftAP DHCP/HTTP
  advertising->setMinInterval(320);
  advertising->setMaxInterval(640);
  BLEDevice::startAdvertising();
  g_bleAdvertising = true;
  Serial.println(F("[BLE] Advertising started: SmartWattMeter"));
}

// ============================================================================
// MQTT Client (PubSubClient with 1024-byte Payload Buffer)
// ============================================================================
void mqttCallback(char* topic, byte* payload, unsigned int length) {
  (void)topic;
  String msg;
  msg.reserve(length + 1);
  for (unsigned int i = 0; i < length; i++) {
    msg += static_cast<char>(payload[i]);
  }
  msg.trim();

  JsonDocument doc;
  if (deserializeJson(doc, msg)) {
    return;
  }

  const char* action = doc["action"] | "";
  if (strcmp(action, "reset_kwh") == 0) {
    g_resetKwhRequested = true;
  } else if (strcmp(action, "update_settings") == 0) {
    bool wifiChanged = false;
    if (applySettingsJson(msg, wifiChanged)) {
      g_settingsDirty = true;
      if (wifiChanged) {
        g_wifiConfigDirty = true;
      }
    }
  }
}

void setupMQTT() {
  mqttClient.setBufferSize(1024);  // Required for full PRD §3.2 JSON payload
  mqttClient.setCallback(mqttCallback);
}

void maintainMQTT() {
  if (WiFi.status() != WL_CONNECTED) {
    return;
  }

  if (mqttClient.connected()) {
    mqttClient.loop();
    return;
  }

  if ((millis() - g_lastMqttAttemptMs) < MQTT_RETRY_INTERVAL_MS) {
    return;
  }
  g_lastMqttAttemptMs = millis();

  DeviceSettings cfg;
  if (xSemaphoreTake(xMutex, pdMS_TO_TICKS(50)) == pdTRUE) {
    cfg = g_settings;
    xSemaphoreGive(xMutex);
  }

  if (strlen(cfg.mqttHost) == 0) {
    return;  // Private MQTT broker not configured yet
  }

  // Automatically use TLS (WiFiClientSecure) for Private MQTT port 8883
  if (cfg.mqttPort == 8883) {
    mqttTlsClient.setInsecure();
    mqttClient.setClient(mqttTlsClient);
  } else {
    mqttClient.setClient(wifiClient);
  }

  mqttClient.setServer(cfg.mqttHost, cfg.mqttPort);
  String clientId = String(cfg.deviceId) + "-" + String((uint32_t)ESP.getEfuseMac(), HEX);
  bool connected = (strlen(cfg.mqttUser) > 0)
                       ? mqttClient.connect(clientId.c_str(), cfg.mqttUser, cfg.mqttPass)
                       : mqttClient.connect(clientId.c_str());
  if (connected) {
    String cmdTopic = String("smartmeter/") + cfg.deviceId + "/command";
    mqttClient.subscribe(cmdTopic.c_str());

    String statusTopic = String("smartmeter/") + cfg.deviceId + "/status";
    mqttClient.publish(statusTopic.c_str(), "{\"online\":true}");
    Serial.printf("[MQTT] Connected to %s:%u (%s)\n",
                  cfg.mqttHost, cfg.mqttPort,
                  (cfg.mqttPort == 8883) ? "TLS Private" : "TCP");
  } else {
    Serial.printf("[MQTT] Connect failed (rc=%d) to %s:%u\n",
                  mqttClient.state(), cfg.mqttHost, cfg.mqttPort);
  }
}

// ============================================================================
// Local Webserver (ESPAsyncWebServer) & Web OTA (/update)
// ============================================================================
bool isAdminPinValid(AsyncWebServerRequest* request) {
  if (strlen(LOCAL_ADMIN_PIN) == 0) {
    return true;
  }
  if (request->hasHeader("X-Admin-Pin")) {
    return request->getHeader("X-Admin-Pin")->value().equals(LOCAL_ADMIN_PIN);
  }
  if (request->hasParam("pin")) {
    return request->getParam("pin")->value().equals(LOCAL_ADMIN_PIN);
  }
  return false;
}

void setupWebServer() {
  DefaultHeaders::Instance().addHeader("Access-Control-Allow-Origin", "*");
  DefaultHeaders::Instance().addHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  DefaultHeaders::Instance().addHeader("Access-Control-Allow-Headers", "Content-Type, X-Admin-Pin");

  server.onNotFound([](AsyncWebServerRequest* request) {
    if (request->method() == HTTP_OPTIONS) {
      request->send(204);
    } else if (g_apModeActive && !request->url().startsWith("/api/") && request->url() != "/update") {
      request->redirect("http://192.168.4.1/");
    } else {
      request->send(404, "application/json", "{\"ok\":false,\"error\":\"Not found\"}");
    }
  });

  server.on("/", HTTP_GET, [](AsyncWebServerRequest* request) {
    Serial.printf("[HTTP] GET / (freeHeap=%u)\n", (unsigned int)ESP.getFreeHeap());
    // Stream directly from PROGMEM Flash (zero LittleFS RAM overhead)
    request->send_P(200, "text/html", HTML_INDEX_PAGE);
  });

  server.on("/api/metrics", HTTP_GET, [](AsyncWebServerRequest* request) {
    request->send(200, "application/json", buildTelemetryJson());
  });

  server.on("/api/settings", HTTP_GET, [](AsyncWebServerRequest* request) {
    request->send(200, "application/json", buildSettingsJson());
  });

  server.on("/api/verify-pin", HTTP_POST, [](AsyncWebServerRequest* request) {
    if (isAdminPinValid(request)) {
      request->send(200, "application/json", "{\"ok\":true,\"message\":\"Admin PIN valid\"}");
    } else {
      request->send(401, "application/json", "{\"ok\":false,\"message\":\"PIN salah\"}");
    }
  });

  server.on(
      "/api/settings",
      HTTP_POST,
      [](AsyncWebServerRequest* request) { (void)request; },
      NULL,
      [](AsyncWebServerRequest* request, uint8_t* data, size_t len, size_t index, size_t total) {
        if (!isAdminPinValid(request)) {
          if (index + len == total) {
            request->send(401, "application/json",
                          "{\"ok\":false,\"message\":\"Unauthorized: masukkan PIN Admin terlebih dahulu\"}");
          }
          return;
        }
        if (index == 0) {
          request->_tempObject = new String();
          static_cast<String*>(request->_tempObject)->reserve(total + 1);
        }
        String* body = static_cast<String*>(request->_tempObject);
        if (body != NULL) {
          for (size_t i = 0; i < len; i++) {
            *body += static_cast<char>(data[i]);
          }
        }
        if (index + len == total) {
          String payload = (body != NULL) ? *body : String("");
          delete body;
          request->_tempObject = NULL;

          bool wifiChanged = false;
          if (applySettingsJson(payload, wifiChanged)) {
            g_settingsDirty = true;
            if (wifiChanged) {
              g_wifiConfigDirty = true;
            }
            request->send(200, "application/json",
                          "{\"ok\":true,\"message\":\"Settings saved to NVS\"}");
          } else {
            request->send(400, "application/json",
                          "{\"ok\":false,\"message\":\"Invalid JSON payload\"}");
          }
        }
      });

  server.on("/api/reset-kwh", HTTP_POST, [](AsyncWebServerRequest* request) {
    if (!isAdminPinValid(request)) {
      request->send(401, "application/json",
                    "{\"ok\":false,\"message\":\"Unauthorized: masukkan PIN Admin terlebih dahulu\"}");
      return;
    }
    g_resetKwhRequested = true;
    request->send(200, "application/json",
                  "{\"ok\":true,\"message\":\"Energy reset queued on PZEM-004T\"}");
  });

  server.on("/api/logs", HTTP_GET, [](AsyncWebServerRequest* request) {
    if (LittleFS.exists(LITTLEFS_LOG_PATH)) {
      request->send(LittleFS, LITTLEFS_LOG_PATH, "application/x-ndjson");
    } else {
      request->send(200, "application/x-ndjson", "");
    }
  });

  server.on("/update", HTTP_GET, [](AsyncWebServerRequest* request) {
    request->send_P(200, "text/html", HTML_OTA_PAGE);
  });

  server.on(
      "/update",
      HTTP_POST,
      [](AsyncWebServerRequest* request) {
        if (!isAdminPinValid(request)) {
          request->send(401, "application/json",
                        "{\"ok\":false,\"message\":\"PIN Admin salah atau belum diisi\"}");
          return;
        }
        bool ok = !Update.hasError();
        AsyncWebServerResponse* response = request->beginResponse(
            ok ? 200 : 500,
            "application/json",
            ok ? "{\"ok\":true,\"message\":\"Firmware updated. Rebooting...\"}"
               : "{\"ok\":false,\"message\":\"OTA update failed\"}");
        response->addHeader("Connection", "close");
        request->send(response);
        if (ok) {
          g_rebootAtMs = millis() + 1500;
          g_rebootPending = true;
        }
      },
      [](AsyncWebServerRequest* request, String filename, size_t index, uint8_t* data, size_t len, bool final) {
        if (!isAdminPinValid(request)) {
          return;
        }
        if (index == 0) {
          Serial.printf("[WebOTA] Start: %s\n", filename.c_str());
          if (!Update.begin(UPDATE_SIZE_UNKNOWN)) {
            Update.printError(Serial);
          }
        }
        if (len > 0 && !Update.hasError()) {
          if (Update.write(data, len) != len) {
            Update.printError(Serial);
          }
        }
        if (final) {
          if (Update.end(true)) {
            Serial.printf("[WebOTA] Success: %u bytes\n", (unsigned int)(index + len));
          } else {
            Update.printError(Serial);
          }
        }
      });

  server.begin();
  Serial.println(F("[HTTP] AsyncWebServer listening on port 80"));
}

// ============================================================================
// ArduinoOTA Setup
// ============================================================================
void setupArduinoOTA() {
  DeviceSettings cfg;
  if (xSemaphoreTake(xMutex, pdMS_TO_TICKS(50)) == pdTRUE) {
    cfg = g_settings;
    xSemaphoreGive(xMutex);
  }
  ArduinoOTA.setHostname(cfg.deviceId);
  if (strlen(LOCAL_ADMIN_PIN) > 0) {
    ArduinoOTA.setPassword(LOCAL_ADMIN_PIN);
  }
  ArduinoOTA.onStart([]() {
    Serial.println(F("[ArduinoOTA] Update started"));
  });
  ArduinoOTA.onEnd([]() {
    Serial.println(F("\n[ArduinoOTA] Update complete"));
  });
  ArduinoOTA.onError([](ota_error_t error) {
    Serial.printf("[ArduinoOTA] Error[%u]\n", (unsigned int)error);
  });
  ArduinoOTA.begin();
}

// ============================================================================
// FreeRTOS Task 1: Sensor Acquisition (Core 1 — High Priority)
// ============================================================================
void TaskSensorRead(void* pvParameters) {
  (void)pvParameters;
  esp_task_wdt_add(NULL);

  TickType_t lastWake = xTaskGetTickCount();
  const TickType_t period = pdMS_TO_TICKS(SENSOR_READ_INTERVAL_MS);
  bool firstSensorCheck = true;
  bool prevSensorValid = false;

  for (;;) {
    // Handle digital kWh reset request safely on UART2
    if (g_resetKwhRequested) {
      g_resetKwhRequested = false;
      bool resetOk = pzem.resetEnergy();
      Serial.printf("[PZEM] Digital kWh reset %s\n", resetOk ? "OK" : "FAILED");
    }

    float v = pzem.voltage();
    float i = pzem.current();
    float p = pzem.power();
    float e = pzem.energy();
    float f = pzem.frequency();
    float pf = pzem.pf();

    bool valid = !isnan(v) && !isnan(i) && !isnan(p) && !isnan(e) && !isnan(f) && !isnan(pf);
    if (firstSensorCheck || valid != prevSensorValid) {
      firstSensorCheck = false;
      prevSensorValid = valid;
      if (valid) {
        Serial.printf("[PZEM] Sensor TERPASANG & TERDETEKSI (V=%.1f V, f=%.1f Hz)\n", v, f);
      } else {
        Serial.println(F("[PZEM] Sensor TIDAK TERDETEKSI! Cek kabel TX->GPIO18, RX->GPIO19, 5V/GND, dan pastikan AC 220V menyala."));
      }
    }
    if (!valid) {
      v = isnan(v) ? 0.0f : v;
      i = isnan(i) ? 0.0f : i;
      p = isnan(p) ? 0.0f : p;
      e = isnan(e) ? 0.0f : e;
      f = isnan(f) ? 0.0f : f;
      pf = isnan(pf) ? 0.0f : pf;
    }

    // Calculated electrical metrics (PRD Section 1.1)
    float s = v * i;
    float q = sqrtf(fmaxf(0.0f, (s * s) - (p * p)));

    if (xSemaphoreTake(xMutex, portMAX_DELAY) == pdTRUE) {
      g_meter.voltageV = v;
      g_meter.currentA = i;
      g_meter.activePowerW = p;
      g_meter.apparentPowerVa = s;
      g_meter.reactivePowerVar = q;
      g_meter.powerFactor = pf;
      g_meter.energyKwh = e;
      g_meter.frequencyHz = f;
      g_meter.estimatedCostIdr = e * g_settings.tariffPerKwh;
      g_meter.uptimeSec = millis() / 1000UL;
      g_meter.rssi = (WiFi.status() == WL_CONNECTED) ? WiFi.RSSI() : -127;
      g_meter.sensorValid = valid;
      g_meter.bleConnected = g_bleConnected;

      if (valid && v > g_settings.vMax) {
        strlcpy(g_meter.alertStatus, "OVER_VOLTAGE", sizeof(g_meter.alertStatus));
      } else if (valid && i > g_settings.iMax) {
        strlcpy(g_meter.alertStatus, "OVER_CURRENT", sizeof(g_meter.alertStatus));
      } else {
        strlcpy(g_meter.alertStatus, "NORMAL", sizeof(g_meter.alertStatus));
      }

      xSemaphoreGive(xMutex);
    }

    esp_task_wdt_reset();
    vTaskDelayUntil(&lastWake, period);
  }
}

// ============================================================================
// FreeRTOS Task 2: Network, MQTT, BLE Notify & OTA (Core 0 — Normal Priority)
// ============================================================================
void TaskNetworkService(void* pvParameters) {
  (void)pvParameters;
  esp_task_wdt_add(NULL);

  g_lastTelemetryMs = millis();

  for (;;) {
    // Handle deferred NVS save (triggered from HTTP or BLE callbacks)
    if (g_settingsDirty) {
      g_settingsDirty = false;
      DeviceSettings cfgCopy;
      if (xSemaphoreTake(xMutex, pdMS_TO_TICKS(100)) == pdTRUE) {
        cfgCopy = g_settings;
        xSemaphoreGive(xMutex);
      }
      saveSettingsToNvs(cfgCopy);
      if (g_settingsChar != NULL) {
        String sJson = buildSettingsJson();
        g_settingsChar->setValue(sJson.c_str());
      }
    }

    // Handle delayed reboot after Web OTA completion
    if (g_rebootPending && (int32_t)(millis() - g_rebootAtMs) >= 0) {
      Serial.println(F("[System] Rebooting after Web OTA..."));
      delay(50);
      ESP.restart();
    }

    maintainWiFi();
    maintainMQTT();
    if (WiFi.status() == WL_CONNECTED) {
      ArduinoOTA.handle();
    }

    // Exact 10-second non-blocking telemetry cadence
    uint32_t nowMs = millis();
    if ((nowMs - g_lastTelemetryMs) >= TELEMETRY_INTERVAL_MS) {
      g_lastTelemetryMs = nowMs;

      String jsonPayload = buildTelemetryJson();
      Serial.println(jsonPayload);

      // Update BLE Telemetry Characteristic (Offline & Provisioning support)
      if (g_telemetryChar != NULL) {
        g_telemetryChar->setValue(jsonPayload.c_str());
        if (g_bleConnected) {
          g_telemetryChar->notify();
        }
      }

      // Publish to MQTT or store in LittleFS offline ring-buffer
      char devId[32];
      if (xSemaphoreTake(xMutex, pdMS_TO_TICKS(50)) == pdTRUE) {
        strlcpy(devId, g_settings.deviceId, sizeof(devId));
        xSemaphoreGive(xMutex);
      } else {
        strlcpy(devId, DEFAULT_DEVICE_ID, sizeof(devId));
      }

      if (mqttClient.connected()) {
        String topic = String("smartmeter/") + devId + "/telemetry";
        if (!mqttClient.publish(topic.c_str(), jsonPayload.c_str())) {
          if (++g_offlineSkipCounter >= 3) {
            g_offlineSkipCounter = 0;
            appendOfflineLog(jsonPayload);
          }
        } else {
          g_offlineSkipCounter = 0;
          flushOneOfflineLogIfReady();
        }
      } else {
        if (++g_offlineSkipCounter >= 3) {
          g_offlineSkipCounter = 0;
          appendOfflineLog(jsonPayload);
        }
      }
    }

    // Rekam sampel tiap 5 detik & kirim batch 3 baris sekaligus tiap 15 detik ke Supabase
    if (strlen(SUPABASE_URL) > 0 && strlen(SUPABASE_ANON_KEY) > 0 &&
        WiFi.status() == WL_CONNECTED &&
        (nowMs - g_lastSupabaseSampleMs) >= SUPABASE_SAMPLE_INTERVAL_MS) {
      g_lastSupabaseSampleMs = nowMs;
      if (g_sbBatchCount < SUPABASE_BATCH_SIZE) {
        if (xSemaphoreTake(xMutex, pdMS_TO_TICKS(50)) == pdTRUE) {
          g_sbBatch[g_sbBatchCount].meter = g_meter;
          g_sbBatch[g_sbBatchCount].tariffPerKwh = g_settings.tariffPerKwh;
          g_sbBatch[g_sbBatchCount].epochSec = time(nullptr);
          xSemaphoreGive(xMutex);
          g_sbBatchCount++;
        }
      }
      if (g_sbBatchCount >= SUPABASE_BATCH_SIZE) {
        syncTelemetryToSupabase();
      }
    }

    esp_task_wdt_reset();
    vTaskDelay(pdMS_TO_TICKS(50));
  }
}

void syncTelemetryToSupabase() {
  if (g_sbBatchCount == 0) {
    return;
  }

  DeviceSettings cfg;
  if (xSemaphoreTake(xMutex, pdMS_TO_TICKS(100)) == pdTRUE) {
    cfg = g_settings;
    xSemaphoreGive(xMutex);
  } else {
    return;
  }

  // Only pause MQTT TLS if free heap is tight (< 48KB); with BLE off in STA mode we have ~90KB+ free!
  bool pausedMqttTls = false;
  if (cfg.mqttPort == 8883 && ESP.getFreeHeap() < 48000) {
    if (mqttClient.connected()) {
      mqttClient.disconnect();
    }
    mqttTlsClient.stop();
    delay(150);
    pausedMqttTls = true;
  }

  if (ESP.getFreeHeap() < 36000) {
    Serial.printf("[Supabase] Skipped batch (freeHeap=%u, maxBlock=%u)\n",
                  (unsigned int)ESP.getFreeHeap(),
                  (unsigned int)ESP.getMaxAllocHeap());
    g_sbBatchCount = 0;
    if (pausedMqttTls) {
      g_lastMqttAttemptMs = 0;
    }
    return;
  }

  JsonDocument doc;
  JsonArray arr = doc.to<JsonArray>();
  for (uint8_t idx = 0; idx < g_sbBatchCount; idx++) {
    const MeterTelemetry& snap = g_sbBatch[idx].meter;
    JsonObject row = arr.add<JsonObject>();
    row["device_id"] = cfg.deviceId;
    if (g_sbBatch[idx].epochSec > 1700000000) {
      struct tm utcTm;
      gmtime_r(&g_sbBatch[idx].epochSec, &utcTm);
      char isoBuf[25];
      strftime(isoBuf, sizeof(isoBuf), "%Y-%m-%dT%H:%M:%SZ", &utcTm);
      row["created_at"] = isoBuf;
    }
    row["voltage_v"] = roundf(snap.voltageV * 10.0f) / 10.0f;
    row["current_a"] = roundf(snap.currentA * 100.0f) / 100.0f;
    row["active_power_w"] = roundf(snap.activePowerW * 10.0f) / 10.0f;
    row["apparent_power_va"] = roundf(snap.apparentPowerVa * 100.0f) / 100.0f;
    row["reactive_power_var"] = roundf(snap.reactivePowerVar * 100.0f) / 100.0f;
    row["power_factor"] = roundf(snap.powerFactor * 100.0f) / 100.0f;
    row["energy_kwh"] = roundf(snap.energyKwh * 1000.0f) / 1000.0f;
    row["frequency_hz"] = roundf(snap.frequencyHz * 10.0f) / 10.0f;
    row["tariff_per_kwh"] = roundf(g_sbBatch[idx].tariffPerKwh * 100.0f) / 100.0f;
    row["estimated_cost_idr"] = roundf(snap.estimatedCostIdr * 100.0f) / 100.0f;
    row["alert_status"] = snap.alertStatus;
    row["sensor_connected"] = snap.sensorValid;
    row["rssi"] = snap.rssi;
  }

  uint8_t sentCount = g_sbBatchCount;
  g_sbBatchCount = 0;

  String body;
  serializeJson(doc, body);

  String endpoint = String(SUPABASE_URL);
  if (endpoint.endsWith("/")) {
    endpoint.remove(endpoint.length() - 1);
  }
  endpoint += "/rest/v1/telemetry_readings";

  esp_task_wdt_reset();
  WiFiClientSecure sbClient;
  sbClient.setInsecure();

  HTTPClient http;
  http.setTimeout(6000);
  if (http.begin(sbClient, endpoint)) {
    http.addHeader("Content-Type", "application/json");
    http.addHeader("apikey", SUPABASE_ANON_KEY);
    http.addHeader("Authorization", String("Bearer ") + SUPABASE_ANON_KEY);
    http.addHeader("Prefer", "return=minimal");

    int code = http.POST(body);
    if (code >= 200 && code < 300) {
      Serial.printf("[Supabase] Saved %u x 5s readings (HTTP %d, freeHeap=%u)\n",
                    (unsigned int)sentCount, code, (unsigned int)ESP.getFreeHeap());
    } else {
      Serial.printf("[Supabase] Batch insert failed (HTTP %d, freeHeap=%u)\n",
                    code, (unsigned int)ESP.getFreeHeap());
    }
    http.end();
  }
  sbClient.stop();
  if (pausedMqttTls) {
    g_lastMqttAttemptMs = 0;  // Reconnect Private MQTT TLS immediately on next loop
  }
  esp_task_wdt_reset();
}

// ============================================================================
// Setup & Loop
// ============================================================================
void setup() {
  Serial.begin(SERIAL_BAUD);
  delay(200);
  Serial.println(F("\n===================================================="));
  Serial.println(F("Smart Watt Meter Online (PZEM-004T v4.0) Starting..."));
  Serial.println(F("===================================================="));

  xMutex = xSemaphoreCreateMutex();
  memset(&g_meter, 0, sizeof(g_meter));
  strlcpy(g_meter.alertStatus, "NORMAL", sizeof(g_meter.alertStatus));

  initWatchdog();
  loadSettingsFromNvs();
  initLittleFS();

  // Initialize UART2 for PZEM-004T v4.0
  Serial2.begin(9600, SERIAL_8N1, PZEM_RX_PIN, PZEM_TX_PIN);

  setupWiFi();
  setupMQTT();
  setupWebServer();
  if (WiFi.status() == WL_CONNECTED) {
    setupArduinoOTA();
    g_otaStarted = true;
    configTime(0, 0, "pool.ntp.org", "time.google.com");
    g_ntpStarted = true;
    Serial.println(F("[BLE] Standby (Wi-Fi Online — RAM reserved for Dual TLS)"));
  } else {
    Serial.println(F("[WiFi] AP Mode ready — BLE kept off so SoftAP has full RAM & 2.4GHz radio"));
  }
  Serial.printf("[MEM] Free heap after setup: %u bytes\n", (unsigned int)ESP.getFreeHeap());

  xTaskCreatePinnedToCore(
      TaskSensorRead,
      "TaskSensorRead",
      3072,
      NULL,
      2,
      &taskSensorHandle,
      1);  // Core 1

  xTaskCreatePinnedToCore(
      TaskNetworkService,
      "TaskNetworkService",
      8192,
      NULL,
      1,
      &taskNetworkHandle,
      0);  // Core 0
}

void loop() {
  // All application logic runs inside pinned FreeRTOS tasks on Core 0 and Core 1.
  vTaskDelay(pdMS_TO_TICKS(1000));
}
