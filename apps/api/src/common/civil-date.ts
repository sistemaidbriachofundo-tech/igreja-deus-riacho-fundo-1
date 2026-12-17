/** Data civil ao meio-dia UTC. Meia-noite UTC vira o dia anterior em America/Sao_Paulo. */
export function civilDateNoon(day: string): Date {
  return new Date(`${day}T12:00:00.000Z`);
}

export function civilDateKey(value: Date): string {
  const month = String(value.getUTCMonth() + 1).padStart(2, "0");
  const day = String(value.getUTCDate()).padStart(2, "0");
  return `${value.getUTCFullYear()}-${month}-${day}`;
}
