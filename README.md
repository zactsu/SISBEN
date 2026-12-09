# Smart Watt Meter Online (PZEM-004T v4.0) — Pure Monitoring Edition

Monorepo implementation of a single-phase smart energy monitoring system based on **ESP32 DevKit V1** and **PZEM-004T v4.0**, accompanied by a **React (Vite + TypeScript)** Website Dashboard and an **Expo (React Native)** Smartphone Application.

## Architecture & Design Constraints

- **Pure Monitoring Only:** No push buttons, no relays, no actuators, and no extra GPIO pins.
- **No External APIs:** No third-party HTTP calls (no external weather/BMKG widgets or CDNs inside the ESP32 local webserver).
- **No ESP-NOW:** Wireless communication uses **Wi-Fi** (STA + AP fallback, MQTT, Local Webserver, OTA) and **BLE** (Provisioning + Offline Telemetry).
- **8 Mandatory Electrical Parameters:**
  1. Voltage ($V$, V) — direct PZEM-004T register
  2. Current ($I$, A) — direct PZEM-004T register
  3. Active Power ($P$, W) — direct PZEM-004T register
  4. Apparent Power ($S$, VA) — computed $S = V \times I$
  5. Reactive Power ($Q$, VAR) — computed $Q = \sqrt{\max(0, S^2 - P^2)}$
  6. Power Factor ($PF$, 0.00–1.00) — direct PZEM-004T register
  7. Cumulative Energy ($E$, kWh) — direct PZEM-004T register
  8. Frequency ($f$, Hz) — direct PZEM-004T register

## Repository Structure

```text
SISBEN/
├── firmware/
│   ├── platformio.ini
│   └── smart_watt_meter/
│       ├── config.h
│       ├── html_page.h
│       └── smart_watt_meter.ino
├── web-dashboard/
│   ├── package.json
│   └── src/
└── mobile-app/
    ├── package.json
    ├── app.json
    └── src/
```

## Hardware Wiring (ESP32 <-> PZEM-004T v4.0)

| PZEM-004T v4.0 Pin | ESP32 DevKit V1 Pin | Notes |
| --- | --- | --- |
| `TX` | `GPIO 16` (`RX2`) | UART2 Receive |
| `RX` | `GPIO 17` (`TX2`) | UART2 Transmit |
| `5V` / `VCC` | `VIN` / `5V` | Power |
| `GND` | `GND` | Common Ground |

No additional input or output GPIO pins are used.

## 1. ESP32 Firmware (`firmware/smart_watt_meter/`)

### Key Features
- **FreeRTOS Dual-Core + Mutex:**
  - `TaskSensorRead` (Core 1, high priority, 1000 ms): reads PZEM-004T via UART2, handles queued digital kWh resets, computes $S$ and $Q$, evaluates `OVER_VOLTAGE` / `OVER_CURRENT` alert flags, updates shared telemetry under `xMutex`, and calls `esp_task_wdt_reset()`.
  - `TaskNetworkService` (Core 0, normal priority): enables Modem Sleep (`WiFi.setSleep(true)`), maintains Wi-Fi STA + AP fallback (`SmartWattMeter-Setup`), runs automatic BLE Advertising (`SmartWattMeter`), publishes PRD telemetry JSON every 10000 ms (via `millis()`) to `smartmeter/{device_id}/telemetry` and BLE Notify, buffers offline records in LittleFS `/offline_log.jsonl`, and serves `ESPAsyncWebServer` + `ArduinoOTA` + Web OTA `/update`.
- **Hardware Task Watchdog:** 30-second timeout (`esp_task_wdt.h`), compatible with both ESP32 Arduino Core 2.x and 3.x.
- **NVS (`Preferences`):** Persists `device_id`, `wifi_ssid`, `wifi_pass`, `mqtt_host`, `mqtt_port`, `tariff`, `v_max`, and `i_max`.

### Build & Upload
- **PlatformIO:**
  ```bash
  cd firmware
  pio run -t upload
  ```
- **Arduino IDE:**
  1. Open `firmware/smart_watt_meter/smart_watt_meter.ino`.
  2. Install libraries: `PZEM004Tv30`, `ArduinoJson` (v7+), `PubSubClient`, `ESPAsyncWebServer`, `AsyncTCP`.
  3. Select board **ESP32 Dev Module** (partition scheme with LittleFS, e.g. *Minimal SPIFFS*) and click **Upload**.

## 2. Website Dashboard (`web-dashboard/`)

```bash
cd web-dashboard
npm install
npm run dev
```

Build for production:
```bash
npm run build
```

Supports three live modes in the header bar: **MQTT WS** (`mqtt.js`), **ESP32 Local** (Fetch API to `/api/metrics`, `/api/settings`, `/api/reset-kwh`, `/update`), and **Demo 10s** (offline 10-second simulator).

## 3. Smartphone App (`mobile-app/`)

```bash
cd mobile-app
npm install
npx expo start
```

Because `react-native-ble-plx` requires native Bluetooth modules, build an Expo Development Client when testing physical BLE on Android/iOS:
```bash
npx expo prebuild
npx expo run:android
```

## Shared Contracts

- **MQTT Telemetry Topic:** `smartmeter/{device_id}/telemetry`
- **MQTT Command Topic:** `smartmeter/{device_id}/command`
- **BLE Device Name:** `SmartWattMeter`
- **BLE Service UUID:** `4fafc201-1fb5-459e-8fcc-c5c9c331914b`
- **BLE Telemetry (READ | NOTIFY):** `beb5483e-36e1-4688-b7f5-ea07361b26a8`
- **BLE Wi-Fi Provisioning (WRITE):** `1c95d5e3-d8f7-413a-bf3d-7a2e5d7be87e`
- **BLE Settings & Command (READ | WRITE):** `d8de624e-140f-4a22-8594-e2216b84a5f2`

## Acceptance Criteria Checklist (PRD Section 7)

- [x] All 8 electrical parameters ($V, I, P, S, Q, PF, E, f$) displayed and updated every 10 seconds.
- [x] Dual-core FreeRTOS separation with `xMutex` and 30-second hardware WDT.
- [x] Non-volatile persistence via `Preferences` (NVS) and `LittleFS`.
- [x] BLE Wi-Fi provisioning + offline telemetry and Web OTA `/update` `.bin` upload.
