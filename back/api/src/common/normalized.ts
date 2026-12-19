// Use the same key for catalogue uniqueness and weekly plan lookups.
export function normalized(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}
