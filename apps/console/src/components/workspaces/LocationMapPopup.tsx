// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Click address -> popup map focused on that location. Incidents show red. */
import { useWorkspaceText } from "../../lib/workspace-copy";
import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { MapPin } from "lucide-react";
import { Modal } from "../Modal";

export function extractLatLng(record: Record<string, unknown>): { lat: number; lng: number; address?: string } | null {
  const loc = record.location as Record<string, unknown> | undefined;
  const coords = loc?.coordinates as Record<string, unknown> | undefined;
  const geom = loc?.geometry as Record<string, unknown> | undefined;
  const lat =
    Number((coords as Record<string, unknown> | undefined)?.latitude ?? (record as Record<string, unknown>).latitude ?? NaN);
  const lng =
    Number((coords as Record<string, unknown> | undefined)?.longitude ?? (record as Record<string, unknown>).longitude ?? NaN);
  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    return { lat, lng, address: String((loc as Record<string, unknown> | undefined)?.address ?? (record as Record<string, unknown>).address ?? "") };
  }
  // GeoJSON Point [lng, lat]
  const arr = (geom as Record<string, unknown> | undefined)?.coordinates as unknown;
  if (Array.isArray(arr) && arr.length >= 2 && Number.isFinite(Number(arr[1])) && Number.isFinite(Number(arr[0]))) {
    return { lat: Number(arr[1]), lng: Number(arr[0]), address: String((loc as Record<string, unknown> | undefined)?.address ?? "") };
  }
  // Direct latitude/longitude fields
  const dlat = Number((record as Record<string, unknown>).latitude);
  const dlng = Number((record as Record<string, unknown>).longitude);
  if (Number.isFinite(dlat) && Number.isFinite(dlng)) {
    return { lat: dlat, lng: dlng, address: String((record as Record<string, unknown>).address ?? "") };
  }
  return null;
}

export function AddressMapPopup({
  open,
  onClose,
  title,
  lat,
  lng,
  address,
  isIncident,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  lat: number;
  lng: number;
  address?: string;
  isIncident?: boolean;
}) {
  const uiCopy = useWorkspaceText();
  const node = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  useEffect(() => {
    if (!open || !node.current) return;
    const map = L.map(node.current, { scrollWheelZoom: true, zoomControl: true }).setView([lat, lng], 16);
    mapRef.current = map;
    L.tileLayer("https://maps.vietmap.vn/maps/tiles/tm/{z}/{x}/{y}.png", {
      maxZoom: 18,
      attribution: "Map data © VietMap",
    }).addTo(map);
    const color = isIncident ? "#dc2626" : "#0d9488";
    L.circleMarker([lat, lng], { radius: 10, color: "#fff", weight: 3, fillColor: color, fillOpacity: 1 })
      .addTo(map)
      .bindPopup(`<strong>${title.replace(/</g, "&lt;")}</strong><br/>${(address || "").replace(/</g, "&lt;")}`)
      .openPopup();
    const t = setTimeout(() => map.invalidateSize(), 200);
    return () => {
      clearTimeout(t);
      mapRef.current = null;
      map.remove();
    };
  }, [open, lat, lng, title, address, isIncident]);
  return (
    <Modal open={open} onClose={onClose} title={title} eyebrow={uiCopy("Bản đồ vị trí")} wide>
      <p className="mb-2 flex items-center gap-1.5 text-xs text-dx-muted">
        <MapPin size={13} className={isIncident ? "text-red-600" : "text-teal-600"} />
        {address || `${lat.toFixed(5)}, ${lng.toFixed(5)}`}
      </p>
      <div ref={node} className="h-[420px] w-full overflow-hidden rounded-xl border border-dx-line" />
    </Modal>
  );
}
