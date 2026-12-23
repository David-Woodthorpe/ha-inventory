import { toCsv } from '$lib/csv';
import { pricingEnabled } from '$lib/server/config';
import { readItemFilters } from '$lib/server/item-filters';
import { listItems } from '$lib/server/items';
import type { Item } from '$lib/types';

type Column = [heading: string, read: (item: Item) => string | number | boolean | null];

const columns: Column[] = [
  ['Name', (item) => item.name],
  ['SKU', (item) => item.sku],
  ['Category', (item) => item.category],
  ['Quantity', (item) => item.quantity],
  ['Unit', (item) => item.unit],
  ['Low-stock threshold', (item) => item.min_quantity],
  ['Location', (item) => item.location?.path_label ?? null],
  ['Manufacturer', (item) => item.manufacturer],
  ['Part number', (item) => item.mpn],
  ['Supplier', (item) => item.supplier],
  ['Supplier URL', (item) => item.supplier_url],
  ...(pricingEnabled
    ? ([
        ['Price', (item) => item.price],
        ['Currency', (item) => (item.price === null ? null : item.currency)]
      ] satisfies Column[])
    : []),
  ['Tags', (item) => item.tags.join(', ')],
  ['Description', (item) => item.description],
  ['Notes', (item) => item.notes],
  ['Datasheet URL', (item) => item.datasheet_url],
  ['Archived', (item) => (item.archived ? 'yes' : 'no')],
  ['Updated', (item) => item.updated_at],
  ['ID', (item) => item.id]
];

/** The item list as a spreadsheet: same filters and order as the page, all pages. */
export function GET({ url }: { url: URL }) {
  const { query } = readItemFilters(url.searchParams);
  const { items } = listItems({ ...query, limit: 100000 });
  const csv = toCsv([
    columns.map(([heading]) => heading),
    ...items.map((item) => columns.map(([, read]) => read(item)))
  ]);
  const date = new Date().toISOString().slice(0, 10);
  return new Response(csv, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="inventory-items-${date}.csv"`,
      'cache-control': 'no-store'
    }
  });
}
