"use client";

import dynamic from "next/dynamic";
import { friendshipPins, type FriendshipPlace } from "../lib/friendship-map";
import s from "./friendship-map.module.css";

const Canvas = dynamic(() => import("./FriendshipMapCanvas").then(mod => mod.FriendshipMapCanvas), {
  ssr: false,
  loading: () => <p className={s.note} role="status">Carregando mapa dos grupos…</p>,
});

export function FriendshipGroupMap({ groups }: { groups: FriendshipPlace[] }) {
  const { pins, unlocated } = friendshipPins(groups);
  return <div data-friendship-coverage="region">
    <p className={s.note}>O ponto é a região do encontro autorizado. Nenhuma casa de membro é marcada.</p>
    {pins.length > 0 ? <Canvas pins={pins} /> : <p className={s.missing} role="status">Nenhum encontro autorizado pôde ser localizado no mapa.</p>}
    {pins.length > 0 && <ul className={s.regionList}>
      {pins.map(pin => <li key={pin.name}><strong>{pin.name}</strong> · {pin.groups.join(", ")}</li>)}
    </ul>}
    {unlocated.length > 0 && <p className={s.missing}>Endereço não localizado, só na lista: {unlocated.join(", ")}.</p>}
  </div>;
}
