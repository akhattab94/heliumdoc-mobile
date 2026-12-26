/** Error details that are safe to log. Database errors carry the query's values, which can include patient data. */
export function safeError(error: unknown): string {
  const e = error as { name?: string; code?: string; cause?: unknown; response?: { status?: number } } | null;
  const cause = e?.cause as { code?: string } | undefined;
  return [e?.name ?? "Error", e?.code ?? cause?.code, e?.response?.status].filter(Boolean).join(" ");
}

export function isDuplicateEntry(error: unknown): boolean {
  const e = error as { code?: string; cause?: { code?: string } } | null;
  return e?.code === "ER_DUP_ENTRY" || e?.cause?.code === "ER_DUP_ENTRY";
}
