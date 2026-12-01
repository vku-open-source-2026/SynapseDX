// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Client-side ESP32 firmware generator for the City IoT workspace. */

export const IOT_MCUS = [
  { id: "esp32", label: "ESP32 DevKit V1" },
  { id: "esp32-s3", label: "ESP32-S3" },
  { id: "esp32-c3", label: "ESP32-C3" },
] as const;

export const IOT_SENSOR_TYPES = [
  { id: "water_level", label: "Mực nước (JSN-SR04T)" },
  { id: "temperature", label: "Nhiệt độ / độ ẩm (DHT22)" },
  { id: "vibration", label: "Rung (SW-420)" },
  { id: "rain", label: "Cảm biến mưa" },
  { id: "flow_rate", label: "Lưu lượng (YF-S201)" },
  { id: "pressure", label: "Áp suất 4–20mA" },
  { id: "turbidity", label: "Độ đục (TSW-20M)" },
  { id: "ph", label: "pH (PH-4502C)" },
  { id: "air_quality", label: "Chất lượng không khí (MQ-135)" },
  { id: "soil_moisture", label: "Độ ẩm đất" },
] as const;

export interface Esp32FirmwareInput {
  sensorId: string;
  sensorType: string;
  mcu: string;
  wifiSsid: string;
  wifiPassword: string;
  mqttHost: string;
  mqttPort: number;
  intervalSeconds: number;
}

export interface Esp32FirmwareResult {
  filename: string;
  code: string;
}

const SENSOR_ALIASES: Record<string, string> = {
  water_level_jsn: "water_level",
  water_level_float: "water_level",
  dht22: "temperature",
  ds18b20: "temperature",
  flow_yfs201: "flow_rate",
  ph4502c: "ph",
  mq135: "air_quality",
  soil: "soil_moisture",
  voltage: "pressure",
  current: "pressure",
  power: "pressure",
};

export function normalizeSensorType(value: unknown): string {
  const raw = String(value ?? "").trim().toLowerCase();
  const normalized = SENSOR_ALIASES[raw] || raw;
  return IOT_SENSOR_TYPES.some((entry) => entry.id === normalized) ? normalized : "temperature";
}

function cpp(value: unknown): string {
  return String(value ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\r/g, "\\r")
    .replace(/\n/g, "\\n")
    .replace(/\t/g, "\\t");
}

function analogPin(mcu: string): string {
  if (mcu === "esp32-s3") return "4";
  if (mcu === "esp32-c3") return "3";
  return "34";
}

function sensorBlock(kind: string, mcu: string): string {
  const analog = analogPin(mcu);
  if (kind === "water_level") {
    const trig = mcu === "esp32" ? "18" : "4";
    const echo = mcu === "esp32" ? "19" : "5";
    return `#define TRIG_PIN ${trig}
#define ECHO_PIN ${echo}
#define CULVERT_DEPTH_CM 220.0f
// ECHO 5V phải qua cầu phân áp 1k/2k trước GPIO 3.3V.
void sensorSetup() { pinMode(TRIG_PIN, OUTPUT); pinMode(ECHO_PIN, INPUT); }
float readSensor() {
  digitalWrite(TRIG_PIN, LOW); delayMicroseconds(2); digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10); digitalWrite(TRIG_PIN, LOW);
  unsigned long us = pulseIn(ECHO_PIN, HIGH, 30000UL);
  if (!us) return NAN;
  float level = CULVERT_DEPTH_CM - us / 58.0f;
  return constrain(level, 0.0f, CULVERT_DEPTH_CM);
}`;
  }
  if (kind === "vibration") {
    return `#define DIGITAL_PIN 13
void sensorSetup() { pinMode(DIGITAL_PIN, INPUT_PULLUP); }
float readSensor() { return digitalRead(DIGITAL_PIN) == LOW ? 1.0f : 0.0f; }`;
  }
  if (kind === "temperature") {
    return `#include <DHT.h>
#define DHTPIN 15
#define DHTTYPE DHT22
DHT dht(DHTPIN, DHTTYPE);
void sensorSetup() { dht.begin(); }
float readSensor() { float t = dht.readTemperature(); return isnan(t) ? NAN : t; }`;
  }
  if (kind === "rain") {
    return `#define RAIN_PIN 14
void sensorSetup() { pinMode(RAIN_PIN, INPUT_PULLUP); }
float readSensor() { return digitalRead(RAIN_PIN) == LOW ? 0.2794f : 0.0f; }`;
  }
  if (kind === "flow_rate") {
    return `#define FLOW_PIN 27
volatile unsigned long pulses = 0;
void sensorSetup() { pinMode(FLOW_PIN, INPUT_PULLUP); attachInterrupt(digitalPinToInterrupt(FLOW_PIN), [](){ pulses++; }, FALLING); }
float readSensor() { pulses = 0; delay(1000); return pulses / 7.5f; }`;
  }
  if (kind === "turbidity") {
    return `#define ANALOG_PIN ${analog}
void sensorSetup() { analogReadResolution(12); }
float readSensor() { int raw = analogRead(ANALOG_PIN); return (4095.0f - raw) * 1000.0f / 4095.0f; }`;
  }
  if (kind === "ph") {
    return `#define ANALOG_PIN ${analog}
void sensorSetup() { analogReadResolution(12); }
float readSensor() { float voltage = analogRead(ANALOG_PIN) * 3.3f / 4095.0f; return 7.0f + (2.5f - voltage) * 3.5f; }`;
  }
  if (kind === "air_quality") {
    return `#define ANALOG_PIN ${analog}
void sensorSetup() { analogReadResolution(12); }
float readSensor() { return 10.0f + analogRead(ANALOG_PIN) * 990.0f / 4095.0f; }`;
  }
  if (kind === "soil_moisture") {
    return `#define ANALOG_PIN ${analog}
void sensorSetup() { analogReadResolution(12); }
float readSensor() { return 100.0f - analogRead(ANALOG_PIN) * 100.0f / 4095.0f; }`;
  }
  return `#define ANALOG_PIN ${analog}
void sensorSetup() { analogReadResolution(12); }
float readSensor() { return analogRead(ANALOG_PIN) * 1000.0f / 4095.0f; }`;
}

export function buildEsp32Firmware(input: Esp32FirmwareInput): Esp32FirmwareResult {
  const sensorId = String(input.sensorId || "").trim();
  if (!/^[A-Za-z0-9_.:@-]{1,128}$/.test(sensorId)) {
    throw new Error("Sensor ID không hợp lệ.");
  }
  if (!input.wifiSsid.trim() || input.wifiSsid.length > 64) {
    throw new Error("WiFi SSID là bắt buộc và tối đa 64 ký tự.");
  }
  if (input.wifiPassword.length > 64) {
    throw new Error("Mật khẩu WiFi tối đa 64 ký tự.");
  }
  if (!/^[A-Za-z0-9_.-]{1,128}$/.test(input.mqttHost.trim())) {
    throw new Error("MQTT host chỉ được là hostname/IP.");
  }
  if (!Number.isInteger(input.mqttPort) || input.mqttPort < 1 || input.mqttPort > 65535) {
    throw new Error("MQTT port phải từ 1 đến 65535.");
  }
  if (!Number.isInteger(input.intervalSeconds) || input.intervalSeconds < 5 || input.intervalSeconds > 3600) {
    throw new Error("Chu kỳ gửi phải từ 5 đến 3600 giây.");
  }
  const mcu = IOT_MCUS.some((entry) => entry.id === input.mcu) ? input.mcu : "esp32";
  const sensorType = normalizeSensorType(input.sensorType);
  const topic = `city/sensors/${sensorId}/data`;
  const filename = `${sensorId}_${mcu}_${sensorType}.ino`.replace(/[^A-Za-z0-9_.-]/g, "_");
  const code = `// Auto-generated by SynapseCity IoT workspace
// SPDX-License-Identifier: Apache-2.0
// Sensor: ${sensorId} | MCU: ${mcu} | Type: ${sensorType}
// MQTT plaintext port ${input.mqttPort}. Install PubSubClient and the sensor
// libraries noted below in Arduino IDE before flashing.
#include <WiFi.h>
#include <PubSubClient.h>
#include <time.h>

const char* WIFI_SSID = "${cpp(input.wifiSsid)}";
const char* WIFI_PASS = "${cpp(input.wifiPassword)}";
const char* MQTT_HOST = "${cpp(input.mqttHost.trim())}";
const uint16_t MQTT_PORT = ${input.mqttPort};
const char* MQTT_TOPIC = "${cpp(topic)}";
const unsigned long INTERVAL_MS = ${input.intervalSeconds}000UL;

WiFiClient mqttClient;
PubSubClient mqtt(mqttClient);

${sensorBlock(sensorType, mcu)}

void ensureMqtt() {
  while (!mqtt.connected()) {
    if (mqtt.connect()) return;
    delay(2000);
  }
}

void setup() {
  Serial.begin(115200);
  sensorSetup();
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  while (WiFi.status() != WL_CONNECTED) delay(500);
  configTime(0, 0, "pool.ntp.org", "time.nist.gov");
  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  mqtt.setBufferSize(2048);
  Serial.println("SynapseCity IoT device ready");
}

void loop() {
  if (WiFi.status() != WL_CONNECTED) {
    WiFi.reconnect();
    delay(1000);
    return;
  }
  ensureMqtt();
  mqtt.loop();
  float value = readSensor();
  if (isnan(value)) {
    Serial.println("Sensor read failed");
    delay(INTERVAL_MS);
    return;
  }
  time_t now = time(nullptr);
  if (now < 1700000000) {
    delay(1000);
    return;
  }
  char timestamp[32];
  strftime(timestamp, sizeof(timestamp), "%Y-%m-%dT%H:%M:%SZ", gmtime(&now));
  char payload[512];
  snprintf(payload, sizeof(payload), "{\\"value\\":%.3f,\\"timestamp\\":\\"%s\\",\\"metadata\\":{\\"source\\":\\"synapsecity-firmware\\"}}", value, timestamp);
  if (mqtt.publish(MQTT_TOPIC, payload, 1)) Serial.println("Reading published");
  else Serial.println("Publish failed; QoS 1 will retry after reconnect");
  delay(INTERVAL_MS);
}
`;
  return { filename, code };
}
