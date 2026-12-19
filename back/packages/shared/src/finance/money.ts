import { z } from 'zod';

export const CostClpSchema = z.string().regex(/^(0|[1-9]\d*)$/, 'Se requieren pesos enteros no negativos');
const SignedClp = z.string().regex(/^-?(0|[1-9]\d*)$/, 'Se requieren pesos enteros');
const SignedUf = z.string().regex(/^-?(0|[1-9]\d*)(\.\d+)?$/, 'Monto en UF inválido');
export const UfPriceSchema = z.string().regex(/^(0|[1-9]\d*)(\.\d+)?$/)
  .refine(value => /[1-9]/.test(value), 'La tasa UF debe ser positiva');

function decimal(value: string) {
  const [whole, fraction = ''] = value.split('.');
  return { units: BigInt(whole + fraction), scale: 10n ** BigInt(fraction.length) };
}

// Denominators are positive. Round the absolute value once, then restore the sign.
function roundRatio(numerator: bigint, denominator: bigint): bigint {
  const magnitude = numerator < 0n ? -numerator : numerator;
  const rounded = (magnitude + denominator / 2n) / denominator;
  return numerator < 0n ? -rounded : rounded;
}

export function clpToUf(clp: string, clpPerUf: string): string {
  const rate = decimal(UfPriceSchema.parse(clpPerUf));
  const cents = roundRatio(BigInt(SignedClp.parse(clp)) * rate.scale * 100n, rate.units);
  const digits = (cents < 0n ? -cents : cents).toString().padStart(3, '0');
  return (cents < 0n ? '-' : '') + digits.slice(0, -2) + '.' + digits.slice(-2);
}

export function ufToClp(uf: string, clpPerUf: string): string {
  const amount = decimal(SignedUf.parse(uf));
  const rate = decimal(UfPriceSchema.parse(clpPerUf));
  return roundRatio(amount.units * rate.units, amount.scale * rate.scale).toString();
}

const AccountSchema = z.object({
  budgetClp: CostClpSchema.nullable(),
  committedClp: CostClpSchema.nullable(),
  spentClp: CostClpSchema.nullable(),
});

export function budgetBalanceClp(account: z.infer<typeof AccountSchema>): string | null {
  const { budgetClp, committedClp, spentClp } = AccountSchema.parse(account);
  if (budgetClp === null || committedClp === null || spentClp === null) return null;
  return (BigInt(budgetClp) - BigInt(committedClp) - BigInt(spentClp)).toString();
}
