// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useEffect, useMemo, useState } from "react";
import { Check, Copy, Download, Loader2, Cpu } from "lucide-react";
import { Modal } from "../Modal";
import { Button } from "../ui";
import {
  buildEsp32Firmware,
  IOT_MCUS,
  IOT_SENSOR_TYPES,
  normalizeSensorType,
} from "../../lib/iotFirmware";

const inputClass =
  "w-full rounded-xl border border-dx-line bg-dx-surface px-3 py-2 text-sm text-dx-fg outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20";
const labelClass = "text-xs font-semibold text-dx-muted";

export function Esp32FirmwareDialog({
  open,
  onClose,
  record,
}: {
  open: boolean;
  onClose: () => void;
  record: Record<string, unknown>;
}) {
  const sensorId = String(record.sensor_code ?? record.id ?? "").trim();
  const [sensorType, setSensorType] = useState(() =>
    normalizeSensorType(record.sensor_type),
  );
  const [mcu, setMcu] = useState("esp32");
  const [wifiSsid, setWifiSsid] = useState("");
  const [wifiPassword, setWifiPassword] = useState("");
  const [mqttHost, setMqttHost] = useState("synapsecity.sbs");
  const [mqttPort, setMqttPort] = useState("1883");
  const [intervalSeconds, setIntervalSeconds] = useState("60");
  const [code, setCode] = useState("");
  const [filename, setFilename] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setCode("");
    setFilename("");
    setError("");
    setCopied(false);
  }, [open, sensorId]);

  const sensorLabel = useMemo(
    () =>
      IOT_SENSOR_TYPES.find((entry) => entry.id === sensorType)?.label ||
      sensorType,
    [sensorType],
  );

  const generate = () => {
    setBusy(true);
    setError("");
    setCopied(false);
    try {
      const result = buildEsp32Firmware({
        sensorId,
        sensorType,
        mcu,
        wifiSsid,
        wifiPassword,
        mqttHost,
        mqttPort: Number(mqttPort),
        intervalSeconds: Number(intervalSeconds),
      });
      setCode(result.code);
      setFilename(result.filename);
    } catch (failure) {
      setCode("");
      setFilename("");
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError("Trình duyệt không cho phép copy tự động. Hãy bôi đen và copy thủ công.");
    }
  };

  const download = () => {
    if (!code) return;
    const blob = new Blob([code], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename || `${sensorId}_esp32.ino`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Xuất code ESP32"
      eyebrow="SynapseCity · IoT firmware"
      wide
    >
      <div className="space-y-4">
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-[11px] leading-5 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          Code được tạo ngay trong trình duyệt. WiFi password và MQTT credential
          không được gửi lên server hay lưu lại. Không commit file firmware có
          chứa mật khẩu.
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1">
            <span className={labelClass}>Sensor ID</span>
            <input className={inputClass} value={sensorId} readOnly />
          </label>
          <label className="space-y-1">
            <span className={labelClass}>Loại cảm biến</span>
            <select
              className={inputClass}
              value={sensorType}
              onChange={(event) => setSensorType(event.target.value)}
            >
              {IOT_SENSOR_TYPES.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.label}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className={labelClass}>MCU</span>
            <select
              className={inputClass}
              value={mcu}
              onChange={(event) => setMcu(event.target.value)}
            >
              {IOT_MCUS.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.label}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className={labelClass}>Chu kỳ gửi (giây)</span>
            <input
              className={inputClass}
              type="number"
              min={5}
              max={3600}
              value={intervalSeconds}
              onChange={(event) => setIntervalSeconds(event.target.value)}
            />
          </label>
          <label className="space-y-1">
            <span className={labelClass}>WiFi SSID (bắt buộc)</span>
            <input
              className={inputClass}
              value={wifiSsid}
              maxLength={64}
              autoComplete="off"
              placeholder="Tên WiFi của thiết bị"
              onChange={(event) => setWifiSsid(event.target.value)}
            />
          </label>
          <label className="space-y-1">
            <span className={labelClass}>Mật khẩu WiFi</span>
            <input
              className={inputClass}
              type="password"
              value={wifiPassword}
              maxLength={64}
              autoComplete="new-password"
              placeholder="Để trống nếu WiFi mở"
              onChange={(event) => setWifiPassword(event.target.value)}
            />
          </label>
          <label className="space-y-1">
            <span className={labelClass}>MQTT host</span>
            <input
              className={inputClass}
              value={mqttHost}
              maxLength={128}
              autoComplete="off"
              onChange={(event) => setMqttHost(event.target.value)}
            />
          </label>
          <label className="space-y-1">
            <span className={labelClass}>MQTT port</span>
            <input
              className={inputClass}
              type="number"
              min={1}
              max={65535}
              value={mqttPort}
              onChange={(event) => setMqttPort(event.target.value)}
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="primary" onClick={generate} disabled={busy}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Cpu size={14} />}
            Tạo code cho {sensorLabel}
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            Đóng
          </Button>
        </div>

        {error ? (
          <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
            {error}
          </p>
        ) : null}

        {code ? (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-mono text-[11px] font-semibold text-dx-muted">
                {filename}
              </p>
              <div className="flex gap-2">
                <Button type="button" variant="ghost" onClick={() => void copy()}>
                  {copied ? <Check size={14} /> : <Copy size={14} />}
                  {copied ? "Đã copy" : "Copy code"}
                </Button>
                <Button type="button" variant="ghost" onClick={download}>
                  <Download size={14} />
                  Tải .ino
                </Button>
              </div>
            </div>
            <textarea
              className="h-80 w-full resize-y rounded-xl border border-dx-line bg-slate-950 p-3 font-mono text-[11px] leading-5 text-slate-100 outline-none"
              value={code}
              readOnly
              spellCheck={false}
              aria-label="ESP32 firmware code"
            />
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
