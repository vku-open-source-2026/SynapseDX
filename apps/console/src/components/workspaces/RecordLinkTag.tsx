// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useEffect, useId, useRef, useState } from "react";
import { Copy, Download, Nfc, QrCode } from "lucide-react";
import QRCode from "react-qr-code";
import { useAdminT } from "../../lib/i18n-context";
import { Modal } from "../Modal";
import { Button } from "../ui";

type NfcWriter = new () => {
  write(
    message: { records: { recordType: "url"; data: string }[] },
    options: { signal: AbortSignal; overwrite: boolean },
  ): Promise<void>;
};

type Feedback = { message: string; error?: boolean };

export function RecordLinkTag({ code, href }: { code: string; href: string }) {
  const t = useAdminT();
  const hintId = useId();
  const svgRef = useRef<SVGSVGElement>(null);
  const pendingWrite = useRef<AbortController | null>(null);
  const [open, setOpen] = useState(false);
  const [writing, setWriting] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>();
  const nfcWriter = (window as Window & { NDEFReader?: NfcWriter }).NDEFReader;

  useEffect(() => () => pendingWrite.current?.abort(), []);

  function close() {
    pendingWrite.current?.abort();
    pendingWrite.current = null;
    setWriting(false);
    setFeedback(undefined);
    setOpen(false);
  }

  function download() {
    if (!svgRef.current) return;
    const svg = new XMLSerializer().serializeToString(svgRef.current);
    const link = document.createElement("a");
    link.href = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    link.download = `report-${code.replace(/[^\p{L}\p{N}._-]/gu, "_")}.svg`;
    link.click();
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(href);
      setFeedback({ message: t("Đã sao chép liên kết.", "Link copied.") });
    } catch {
      setFeedback({ error: true, message: t("Hãy chọn và sao chép liên kết trong ô bên trên.", "Select and copy the link from the field above.") });
    }
  }

  async function writeNfc() {
    if (!nfcWriter || pendingWrite.current) return;
    const controller = new AbortController();
    pendingWrite.current = controller;
    setWriting(true);
    setFeedback({ message: t("Áp điện thoại vào thẻ và giữ đến khi ghi xong.", "Hold your phone against the tag until writing finishes.") });
    try {
      await new nfcWriter().write(
        { records: [{ recordType: "url", data: href }] },
        { signal: controller.signal, overwrite: true },
      );
      if (!controller.signal.aborted) {
        setFeedback({ message: t("Đã ghi liên kết vào thẻ NFC.", "Link written to the NFC tag.") });
      }
    } catch {
      if (!controller.signal.aborted) {
        setFeedback({
          error: true,
          message: t("Ghi thẻ thất bại. Hãy bật NFC, kiểm tra quyền và thử lại với thẻ có thể ghi.", "Writing failed. Turn on NFC, check permissions and retry with a writable tag."),
        });
      }
    } finally {
      if (pendingWrite.current === controller) {
        pendingWrite.current = null;
        setWriting(false);
      }
    }
  }

  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <QrCode size={16} aria-hidden="true" />
        {t("QR / NFC báo sự cố", "Incident QR / NFC")}
      </Button>
      <Modal open={open} onClose={close} title={t("QR / NFC báo sự cố", "Incident QR / NFC")} eyebrow={code} describedBy={hintId}>
        <div className="space-y-4">
          <p id={hintId} className="text-sm text-dx-muted">
            {t("Quét mã hoặc chạm thẻ để mở form báo sự cố của tài sản này.", "Scan the code or tap the tag to report an issue with this asset.")}
          </p>
          <svg ref={svgRef} width="256" height="256" viewBox="0 0 256 256" className="mx-auto block h-auto max-w-full" role="img" aria-label={t("Mã QR báo sự cố", "Incident report QR code")}>
            <rect width="256" height="256" fill="white" />
            <g transform="translate(24 24)">
              <QRCode value={href} size={208} level="M" />
            </g>
          </svg>
          <label className="block text-sm font-medium">
            {t("Liên kết báo sự cố", "Incident report link")}
            <input readOnly value={href} onFocus={(event) => event.currentTarget.select()} className="mt-1 block w-full rounded-lg border border-dx-line bg-dx-surface px-3 py-2 font-mono text-xs" />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={download}><Download size={16} aria-hidden="true" />{t("Tải QR (SVG)", "Download QR (SVG)")}</Button>
            <Button onClick={() => void copyLink()}><Copy size={16} aria-hidden="true" />{t("Sao chép link", "Copy link")}</Button>
            {nfcWriter && (
              <Button onClick={() => void writeNfc()} disabled={writing}><Nfc size={16} aria-hidden="true" />{t("Ghi thẻ NFC", "Write NFC tag")}</Button>
            )}
          </div>
          <p className="text-sm text-dx-muted">
            {nfcWriter
              ? t("Thao tác ghi sẽ thay thế nội dung trên thẻ.", "Writing replaces the content on the tag.")
              : t("Để ghi thẻ trên thiết bị này, hãy sao chép link vào ứng dụng ghi NFC hoặc mở trang quản lý bằng Chrome trên Android có NFC.", "To write a tag on this device, copy the link into an NFC writer app or open the workspace in Chrome on an NFC-capable Android device.")}
          </p>
          {feedback && <p role={feedback.error ? "alert" : "status"} className={feedback.error ? "text-sm text-rose-700 dark:text-rose-300" : "text-sm text-dx-fg"}>{feedback.message}</p>}
        </div>
      </Modal>
    </>
  );
}
