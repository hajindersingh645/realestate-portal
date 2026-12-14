/** `999` or `999.50` rupees → `99900` paise; null when it is not an amount. */
export function toMinor(text: string): string | null {
  const [whole = '', paise = '', ...rest] = text.trim().split('.');
  if (rest.length > 0 || !/^\d{1,12}$/.test(whole) || !/^\d{0,2}$/.test(paise)) return null;
  const minor = BigInt(whole) * 100n + BigInt(paise.padEnd(2, '0'));
  return minor > 0n ? String(minor) : null;
}

export function fromMinor(minor: string): string {
  const value = BigInt(minor);
  const paise = String(value % 100n).padStart(2, '0');
  return paise === '00' ? String(value / 100n) : `${String(value / 100n)}.${paise}`;
}

export function money(minor: string, currency = 'INR'): string {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency }).format(
    Number(minor) / 100,
  );
}
