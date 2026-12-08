// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useWorkspaceText } from "../../lib/workspace-copy";
import { useContext, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Crosshair, Layers, MapPin, Maximize2, Search } from 'lucide-react';
import { httpClient } from '../../lib/httpClient';
import { safeCellText, type RuntimeWidget, type WidgetData } from '../../lib/workspaces';
import { RecordSelection } from './RecordSelection';

import { recordGeometry } from '../../lib/mapGeometry';

export function MapWidget({widget,data,preview,onSpatialSearch,onRetry}:{widget:RuntimeWidget;data?:WidgetData;preview?:boolean;onSpatialSearch?:(bbox:string)=>void;onRetry?:()=>void}) {
  const uiCopy = useWorkspaceText();
  const node = useRef<HTMLDivElement>(null), mapRef = useRef<L.Map | null>(null);
  // Null-safe outside the member runtime (admin builder preview).
  const selection = useContext(RecordSelection);
  const select = selection?.select;
  const [tilesFailed,setTilesFailed] = useState(false), [showLayer,setShowLayer] = useState(true), [retryKey,setRetryKey] = useState(0);
  const [expandedEmpty, setExpandedEmpty] = useState(false);
  const rows = data?.rows ?? [];
  const located = rows.map(row=>({row,geometry:recordGeometry(row)})).filter(item=>item.geometry);
  const collapsedEmpty = !preview && Boolean(data) && located.length === 0 && !expandedEmpty;
  const boundsRef = useRef<L.LatLngBounds | null>(null);
  useEffect(()=>{
    if (collapsedEmpty || !node.current) return;
    const map=L.map(node.current,{scrollWheelZoom:true,zoomControl:false}).setView([16.06,108.22],6);
    mapRef.current=map;L.control.zoom({position:'bottomright'}).addTo(map);
    const tileUrls=new Map<HTMLImageElement,string>();
    class Tiles extends L.TileLayer {
      createTile(coords:L.Coords,done:L.DoneCallback) {
        const tile=document.createElement('img'); tile.alt=''; tile.setAttribute('role','presentation');
        // Tokens stay in the Authorization header; the refresh-aware HTTP
        // client rotates sessions before loading protected provider tiles.
        httpClient.get<Blob>(`/v1/capabilities/geo/tiles/${coords.z}/${coords.x}/${coords.y}.png`,{responseType:'blob'}).then(response=>{
          if(!mapRef.current)return;
          const url=URL.createObjectURL(response.data);tileUrls.set(tile,url);
          tile.onload=()=>done(undefined,tile);tile.onerror=()=>{setTilesFailed(true);done(new Error('Map tile failed'),tile);};tile.src=url;
        }).catch(()=>{setTilesFailed(true);done(new Error('Map tiles unavailable'),tile);});
        return tile;
      }
    }
    if(!preview) new Tiles('',{maxZoom:18,attribution:'Map data © VietMap',keepBuffer:1}).on('tileunload',(event:L.TileEvent)=>{const tile=(event as L.TileEvent).tile as HTMLImageElement;const url=tileUrls.get(tile);if(url)URL.revokeObjectURL(url);tileUrls.delete(tile);}).addTo(map);
    const observer=new ResizeObserver(()=>map.invalidateSize());observer.observe(node.current);
    return ()=>{observer.disconnect();mapRef.current=null;map.remove();tileUrls.forEach(url=>URL.revokeObjectURL(url));};
  },[preview,retryKey,collapsedEmpty]);
  useEffect(()=>{
    const map=mapRef.current;if(!map || collapsedEmpty)return;
    const group=L.featureGroup();
    for(const {row,geometry} of located){
      try{
        // Incidents must stand out in red (user request). Severity tunes the shade:
        // critical/high -> deep red, others -> vivid red. Non-incidents stay teal.
        const isIncident = String(widget.resource || "").toLowerCase().includes("incident");
        const sev = String(row.severity ?? "").toLowerCase();
        const color = isIncident
          ? (["critical", "high"].includes(sev) ? "#dc2626" : "#ef4444")
          : (['critical','high','active','in_progress'].includes(String(row.severity??row.status))?'#e46d47':'#13a89e');
        const rowLabel=safeCellText(row.name??row.title??row.id);
        const layer=L.geoJSON(geometry as GeoJSON.Geometry,{style:{color,weight:2,fillOpacity:.12},pointToLayer:(_,latlng)=>L.circleMarker(latlng,{radius:8,color:'#fff',weight:2,fillColor:color,fillOpacity:1})});
        const popup=document.createElement('div');const title=document.createElement('strong');title.textContent=rowLabel;popup.append(title);
        const info=document.createElement('p');info.textContent=[row.status,row.address,row.district].filter(Boolean).join(' · ');popup.append(info);
        const open=document.createElement('button');open.textContent='View details';open.className='mt-2 font-semibold text-teal-700';open.onclick=()=>select?.(widget.resource||'',row);popup.append(open);
        // Leaflet renders paths as anonymous <path> elements. Give each feature
        // a real accessible name and keyboard activation so the map is usable
        // without a mouse (and so E2E can target a specific record).
        layer.eachLayer((feature)=>{
          feature.once('add',()=>{
            const el=(feature as L.Path).getElement?.();
            if(!el)return;
            el.setAttribute('role','button');
            el.setAttribute('aria-label',`View ${rowLabel}`);
            el.setAttribute('tabindex','0');
            el.addEventListener('keydown',(event)=>{
              const key=(event as KeyboardEvent).key;
              if(key==='Enter'||key===' '){event.preventDefault();select?.(widget.resource||'',row);}
            });
          });
        });
        layer.bindPopup(popup);layer.on('click',()=>select?.(widget.resource||'',row));group.addLayer(layer);
      }catch{/* Malformed geometry is excluded without breaking other features. */}
    }
    const bounds=group.getBounds();boundsRef.current=bounds.isValid()?bounds:null;
    if(showLayer)group.addTo(map);if(bounds.isValid())map.fitBounds(bounds,{padding:[35,35],maxZoom:14});
    return()=>{group.remove();};
  },[data,showLayer,select,widget.resource,collapsedEmpty]);
  if (collapsedEmpty) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-dx-line bg-dx-subtle/50 px-4 py-3 text-xs text-dx-muted">
        <span className="flex items-center gap-2">
          <MapPin size={14} className="shrink-0 text-teal-600" />
          <span>
            {located.length} {" "}{uiCopy("located ·")}{" "} {rows.length - located.length} {" "}{uiCopy("without location — Records appear on the map when valid coordinates or GeoJSON are available.")}
          </span>
        </span>
        <button
          type="button"
          onClick={() => setExpandedEmpty(true)}
          className="rounded-lg border border-dx-line bg-dx-surface px-3 py-1.5 text-xs font-semibold text-dx-fg hover:bg-dx-subtle"
        >
          {uiCopy("Show map")}
        </button>
      </div>
    );
  }
  return <div className="space-y-3">
    <div className="relative isolate overflow-hidden rounded-xl border border-dx-line bg-[#e9eff0]">
      <div ref={node} className="z-0 h-[420px] w-full" aria-label={`${widget.title} interactive map`} />
      <div className="absolute left-3 top-3 z-[401] flex gap-1 rounded-lg border border-slate-200 bg-white p-1 shadow-sm">
        <button className="map-control" type="button" aria-label={uiCopy("Fit all locations")} onClick={()=>{if(boundsRef.current)mapRef.current?.fitBounds(boundsRef.current,{padding:[35,35],maxZoom:14});}}><Crosshair size={16}/></button>
        <button className="map-control" type="button" aria-label={uiCopy("Toggle map records")} aria-pressed={showLayer} onClick={()=>setShowLayer(!showLayer)}><Layers size={16}/></button>
        {onSpatialSearch?<button className="map-control" type="button" aria-label={uiCopy("Search this area")} title={uiCopy("Search this area")} onClick={()=>{const bounds=mapRef.current?.getBounds();if(!bounds)return;const sw=bounds.getSouthWest(),ne=bounds.getNorthEast();onSpatialSearch([sw.lng,sw.lat,ne.lng,ne.lat].map(value=>value.toFixed(6)).join(','));}}><Search size={16}/></button>:null}
        <button className="map-control" type="button" aria-label={uiCopy("Expand map")} onClick={()=>{void node.current?.parentElement?.requestFullscreen?.();}}><Maximize2 size={16}/></button>
      </div>
      <div className="absolute bottom-4 left-3 z-[401] flex items-center gap-2 rounded-lg bg-white/95 px-3 py-2 text-[11px] font-medium text-slate-600 shadow-sm"><span className="inline-block h-2 w-2 rounded-full bg-teal-500"/>{located.length} {" "}{uiCopy("located ·")}{" "} {rows.length-located.length} {" "}{uiCopy("without location")}{preview?' · Layout preview':''}{expandedEmpty?<button type="button" onClick={()=>setExpandedEmpty(false)} className="ml-2 font-semibold text-teal-700 hover:underline">{uiCopy("Collapse")}</button>:null}</div>
    </div>
    {tilesFailed?<p role="status" className="flex flex-wrap items-center gap-2 text-xs text-amber-700"><span>{uiCopy("The basemap is unavailable. Your record locations are still displayed.")}</span><button type="button" onClick={()=>{setTilesFailed(false);setRetryKey(key=>key+1);onRetry?.();}} className="rounded-lg border border-amber-300 px-2 py-0.5 font-semibold hover:bg-amber-50">{uiCopy("Retry")}</button></p>:null}
    {!preview&&located.length===0?<p className="flex items-center gap-2 text-xs text-dx-muted"><MapPin size={14}/>{uiCopy("Records appear here when valid coordinates or GeoJSON are available.")}</p>:null}
  </div>;
}
