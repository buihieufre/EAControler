type DecimalLike = { toString(): string } | number | string | null | undefined;

export function num(value: DecimalLike): number {
  if (value === null || value === undefined) return 0;
  const parsed = Number(value.toString());
  return Number.isFinite(parsed) ? parsed : 0;
}

export function numOrNull(value: DecimalLike): number | null {
  if (value === null || value === undefined) return null;
  const parsed = Number(value.toString());
  return Number.isFinite(parsed) ? parsed : null;
}

export function iso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

export function isoRequired(value: Date): string {
  return value.toISOString();
}

export function toBigIntString(value: bigint | string | number): string {
  return String(value);
}
