"use client";

import dynamic from "next/dynamic";
import { friendshipPins, type FriendshipPlace } from "../lib/friendship-map";
import s from "./friendship-map.module.css";

const Canvas = dynamic(() => import("./FriendshipMapCanvas").then(mod => mod.FriendshipMapCanvas), {
  ssr: false,
  loading: () => <p className={s.note} role="status">Carregando mapa dos grupos…</p>,
});

export function FriendshipGroupMap({ groups, onSelectRegion, selectedRegion = "" }: {
  groups: FriendshipPlace[];
  onSelectRegion?: (regionName: string) => void;
  selectedRegion?: string;
}) {
  const { pins, unlocated } = friendshipPins(groups);
  return <div data-friendship-coverage="region">
    <p className={s.note}>O ponto é a região do encontro autorizado. Nenhuma casa de membro é marcada.</p>
    {pins.length > 0 ? <Canvas pins={pins} selectedRegion={selectedRegion} onSelectRegion={onSelectRegion} /> : <p className={s.missing} role="status">Nenhum encontro autorizado pôde ser localizado no mapa.</p>}
    {pins.length > 0 && <ul className={s.regionList}>
      {pins.map(pin => <li key={pin.name}>
        <button type="button" aria-pressed={selectedRegion === pin.name} onClick={() => onSelectRegion?.(pin.name)}>
          <strong>{pin.name}</strong> · {pin.groups.join(", ")}
        </button>
      </li>)}
    </ul>}
    {unlocated.length > 0 && <p className={s.missing}>Endereço não localizado, só na lista: {unlocated.join(", ")}.</p>}
  </div>;
}
