import { z } from 'zod';

// Project-local civil dates. UTC is only a coordinate system for counting days.
const DAY_MS = 86_400_000;
export const LocalDateSchema = z.string().date().refine(value => !value.startsWith('0000'),
  'El año debe estar entre 0001 y 9999');

export function day(date: string): number {
  return Date.parse(date + 'T00:00:00Z') / DAY_MS;
}

const firstDay = day('0001-01-01');
const lastDay = day('9999-12-31');

export function dateOf(value: number): string {
  if (!Number.isInteger(value) || value < firstDay || value > lastDay) {
    throw new RangeError('Fecha calculada fuera de rango');
  }
  return new Date(value * DAY_MS).toISOString().slice(0, 10);
}
