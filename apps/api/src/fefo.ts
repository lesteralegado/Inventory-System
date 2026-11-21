export interface IssueBatch {
  batch_id: string;
  batch_number: string;
  expiry_date: string | null;
  available: number;
}

export type Allocation = IssueBatch & { take: number };

export function allocateFefo(
  batches: readonly IssueBatch[],
  quantity: number,
  today: string,
  allowExpired = false,
) {
  const eligible = batches.filter(
    (batch) =>
      batch.available > 0 &&
      (allowExpired || !batch.expiry_date || batch.expiry_date >= today),
  );
  eligible.sort(
    (a, b) =>
      (a.expiry_date ?? "9999-99-99").localeCompare(
        b.expiry_date ?? "9999-99-99",
      ) || a.batch_id.localeCompare(b.batch_id),
  );
  const available = eligible.reduce(
    (total, batch) => total + batch.available,
    0,
  );
  const allocations: Allocation[] = [];
  if (available >= quantity) {
    let remaining = quantity;
    for (const batch of eligible) {
      if (!remaining) break;
      const take = Math.min(batch.available, remaining);
      allocations.push({
        batch_id: batch.batch_id,
        batch_number: batch.batch_number,
        expiry_date: batch.expiry_date,
        available: batch.available,
        take,
      });
      remaining -= take;
    }
  }
  return { available, allocations };
}
