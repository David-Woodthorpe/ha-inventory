import type { ItemListParams } from '$lib/types';
import { pricingEnabled } from './config';

const SORTS = new Set(['name', 'category', 'quantity', 'updated_at', 'created_at', 'value']);

/** Read the item list's URL filters, shared by the page and its CSV download. */
export function readItemFilters(params: URLSearchParams) {
  const requested = params.get('sort') ?? 'name';
  const sort = SORTS.has(requested) && (pricingEnabled || requested !== 'value') ? requested : 'name';
  const filters = {
    q: (params.get('q') ?? '').trim(),
    category: params.get('category') ?? '',
    tag: params.get('tag') ?? '',
    location: params.get('location') ?? '',
    low: params.get('low') === '1',
    archived: params.get('archived') === '1',
    sort
  };
  const query: ItemListParams = {
    q: filters.q,
    category: filters.category || undefined,
    tag: filters.tag || undefined,
    location_id: filters.location || undefined,
    low_stock: filters.low,
    include_archived: filters.archived,
    sort,
    order: sort === 'updated_at' || sort === 'created_at' ? 'desc' : 'asc'
  };
  return { filters, query };
}
