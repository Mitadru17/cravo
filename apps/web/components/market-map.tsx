"use client";

import { OFFLINE } from "./offline";

import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect, useRef } from "react";
import type { MarketPlace, MarketPoint } from "./markets";

export default function MarketMap({ centre, zoom, places, selected, onSelect, onMove }: {
  centre: MarketPoint; zoom:number; places: MarketPlace[]; selected: string;
  onSelect: (id: string) => void; onMove: (point: MarketPoint) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map>(null);
  const layer = useRef<L.LayerGroup>(null);
  useEffect(() => {
    if (OFFLINE || !host.current) return;
    const instance = L.map(host.current, {scrollWheelZoom:false});
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom:19, attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(instance);
    layer.current = L.layerGroup().addTo(instance);
    map.current = instance;
    instance.on("moveend", () => {
      const {lat,lng} = instance.getCenter();
      onMove({lat,lon:lng});
    });
    return () => {instance.remove();map.current=null;layer.current=null;};
  }, [onMove]);

  useEffect(() => {map.current?.setView([centre.lat,centre.lon], zoom, {animate:false});}, [centre, zoom]);
  useEffect(() => {
    const group = layer.current;
    if (!group) return;
    group.clearLayers();
    for (const place of places) {
      const active = place.id === selected;
      const marker = L.circleMarker([place.lat,place.lon], {
        radius:active ? 10 : 7, color:"#fff9e9", weight:2, fillColor:active ? "#a65c21" : "#276459", fillOpacity:1,
      });
      const label = document.createElement("span");
      label.textContent = place.name;
      marker.bindTooltip(label).on("click", () => onSelect(place.id)).addTo(group);
      if (active) {
        marker.bringToFront();
        map.current?.panInside(marker.getLatLng(), {padding:[24,24],animate:false});
        marker.openTooltip();
      }
    }
  }, [places, selected, onSelect]);

  if (OFFLINE) return null;
  return <div ref={host} className="market-map" aria-label="Map of nearby markets. All markers are also listed next to the map." />;
}
