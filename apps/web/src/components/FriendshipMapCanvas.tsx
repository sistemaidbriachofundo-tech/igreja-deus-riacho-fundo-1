"use client";

import L from "leaflet";
import { useEffect, useRef, useState } from "react";
import type { FriendshipPin } from "../lib/friendship-map";
import "leaflet/dist/leaflet.css";
import s from "./friendship-map.module.css";

const temple: L.LatLngTuple = [-15.889280625, -48.016895451];

export function FriendshipMapCanvas({ pins, onSelectRegion, selectedRegion = "" }: {
  pins: FriendshipPin[];
  onSelectRegion?: (regionName: string) => void;
  selectedRegion?: string;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const selectRef = useRef(onSelectRegion);
  selectRef.current = onSelectRegion;
  const [tilesFailed, setTilesFailed] = useState(false);

  useEffect(() => {
    if (!viewport.current || pins.length === 0) return;
    const map = L.map(viewport.current, { zoomControl: true, scrollWheelZoom: true, attributionControl: true });
    map.attributionControl.setPrefix(false);
    const tiles = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 16,
      attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>',
    }).addTo(map);
    let reported = false;
    tiles.on("tileerror", () => {
      if (reported) return;
      reported = true;
      setTilesFailed(true);
    });
    const bounds = L.latLngBounds([temple, ...pins.map((pin): L.LatLngTuple => [pin.latitude, pin.longitude])]);
    map.fitBounds(bounds, { padding: [28, 28], maxZoom: 13, animate: false });
    const layer = L.layerGroup().addTo(map);
    for (const pin of pins) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = s.marker;
      button.dataset.region = pin.name;
      button.textContent = String(pin.groups.length);
      button.setAttribute("aria-label", `${pin.name}: ${pin.groups.join(", ")}. Região do encontro, não é casa.`);
      button.addEventListener("click", () => selectRef.current?.(pin.name));
      L.marker([pin.latitude, pin.longitude], {
        icon: L.divIcon({ className: s.markerAnchor, html: button, iconSize: [36, 36] }),
        keyboard: false,
      }).bindTooltip(`${pin.name} · ${pin.groups.join(", ")}`, { direction: "top", offset: [0, -16] }).addTo(layer);
    }
    return () => { map.remove(); };
  }, [pins]);

  useEffect(() => {
    viewport.current?.querySelectorAll<HTMLButtonElement>("[data-region]").forEach(button => {
      button.setAttribute("aria-pressed", String(button.dataset.region === selectedRegion));
    });
  }, [pins, selectedRegion, tilesFailed]);

  return <div className={s.map} data-friendship-map="administrative-region">
    {tilesFailed && <p className={s.note} role="status">Os mapas externos não carregaram. As regiões continuam na lista.</p>}
    <div className={s.viewport} ref={viewport} />
  </div>;
}
