/** Mesmos 8 campos básicos da visão da Ficha 360. */
export type RegistrationCompletenessInput = {
  displayName?: string | null;
  email?: string | null;
  address?: string | null;
  birthDate?: string | Date | null;
  sex?: string | null;
  firstAttendedOn?: string | Date | null;
  householdLabel?: string | null;
  householdId?: string | null;
  photoUrl?: string | null;
  hasPhoto?: boolean | null;
};

export function registrationCompleteness(input: RegistrationCompletenessInput): {
  filled: number;
  total: number;
  percent: number;
} {
  const fields = [
    input.displayName,
    input.email,
    input.address,
    input.birthDate,
    input.sex,
    input.firstAttendedOn,
    input.householdLabel || input.householdId,
    input.photoUrl || input.hasPhoto,
  ];
  const filled = fields.filter((value) => Boolean(value)).length;
  const total = fields.length;
  return { filled, total, percent: Math.round((filled / total) * 100) };
}

export function registrationCompletenessPercent(input: RegistrationCompletenessInput): number {
  return registrationCompleteness(input).percent;
}
