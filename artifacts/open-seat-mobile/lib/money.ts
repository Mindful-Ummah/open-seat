/** Same as the website's formatMoney: whole amounts without cents. */
export function formatMoney(minor: number, currency: string, exact = false): string {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: currency || "CAD",
    minimumFractionDigits: exact ? 2 : 0,
    maximumFractionDigits: exact ? 2 : minor % 100 === 0 ? 0 : 2,
  }).format(minor / 100);
}

export function errorText(err: unknown): string {
  const e = err as { data?: { error?: string }; message?: string } | null;
  return e?.data?.error ?? e?.message ?? "Please try again.";
}
