// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { describe, expect, it } from "vitest";
import {
  buildEsp32Firmware,
  normalizeSensorType,
} from "../src/lib/iotFirmware";

describe("IoT ESP32 firmware generator", () => {
  it("builds a ready-to-flash sketch for the selected sensor", () => {
    const result = buildEsp32Firmware({
      sensorId: "cong-nc-001-wl",
      sensorType: "water_level",
      mcu: "esp32",
      wifiSsid: "CityNet",
      wifiPassword: "secret",
      mqttHost: "synapsecity.sbs",
      mqttPort: 1883,
      intervalSeconds: 60,
    });
    expect(result.filename).toBe("cong-nc-001-wl_esp32_water_level.ino");
    expect(result.code).toContain('const char* MQTT_TOPIC = "city/sensors/cong-nc-001-wl/data";');
    expect(result.code).toContain("TRIG_PIN 18");
    expect(result.code).toContain('const char* WIFI_SSID = "CityNet";');
    expect(result.code).toContain("mqtt.publish(MQTT_TOPIC, payload, 1)");
  });

  it("normalizes legacy sensor type aliases", () => {
    expect(normalizeSensorType("water_level_jsn")).toBe("water_level");
    expect(normalizeSensorType("flow_yfs201")).toBe("flow_rate");
    expect(normalizeSensorType("unknown-device")).toBe("temperature");
  });

  it("rejects unsafe sensor ids before generating credentials into code", () => {
    expect(() =>
      buildEsp32Firmware({
        sensorId: "../../etc/passwd",
        sensorType: "temperature",
        mcu: "esp32",
        wifiSsid: "CityNet",
        wifiPassword: "",
        mqttHost: "synapsecity.sbs",
        mqttPort: 1883,
        intervalSeconds: 60,
      }),
    ).toThrow(/Sensor ID/);
  });
});
