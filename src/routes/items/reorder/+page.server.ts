import { listItems } from '$lib/server/items';
import type { Item } from '$lib/types';

const NO_SUPPLIER = 'No supplier set';

/** Everything at or below its low-stock threshold, grouped by who sells it. */
export function load() {
  const { items, total } = listItems({ low_stock: true, limit: 100000 });
  const groups = new Map<string, { supplier: string; items: Item[] }>();
  for (const item of items) {
    const supplier = item.supplier?.trim() || NO_SUPPLIER;
    const key = supplier.toLowerCase();
    const group = groups.get(key) ?? { supplier, items: [] };
    group.items.push(item);
    groups.set(key, group);
  }
  return {
    total,
    groups: [...groups.values()].sort(
      (a, b) =>
        Number(a.supplier === NO_SUPPLIER) - Number(b.supplier === NO_SUPPLIER) ||
        a.supplier.localeCompare(b.supplier)
    )
  };
}
