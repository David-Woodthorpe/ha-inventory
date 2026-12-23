import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import path from 'node:path';
import type {
  SignedOutHost,
  Attachment,
  Item,
  ItemDetail,
  ItemListParams,
  ItemListResult,
  ItemRef
} from '$lib/types';
import { categoryLookup, ensureCategory, listCategories } from './categories';
import { db, nowIso, transaction } from './db';
import { defaultCurrency, pricingEnabled, uploadDir } from './config';
import { ApiError, conflict, notFound } from './errors';
import { getDescendantIds, getLocations } from './locations';
import {
  itemCreateSchema,
  itemUpdateSchema,
  parseWith,
  stockAdjustSchema,
  type ItemInput
} from './schemas';
import {
  round2,
  toAttachment,
  toItem,
  toMovement,
  toServiceRecord,
  type HydrateContext,
  type ItemRow
} from './serialize';
import { deleteServiceCalendarEvent, requestServiceCalendarSync } from './calendar';
import {
  addStock,
  adjustItemStock,
  ensureItemCanBeDeleted,
  getAllAllocations,
  getComponentHosts,
  getHostComponents,
  getItemMovements,
  getItemStock,
  listAllStock,
  moveAllStock
} from './stock';

type SqlValue = string | number | null;

const itemColumns = [
  'name',
  'sku',
  'description',
  'category',
  'quantity',
  'unit',
  'min_quantity',
  'location_id',
  'manufacturer',
  'mpn',
  'supplier',
  'supplier_url',
  'price',
  'currency',
  'datasheet_url',
  'notes',
  'tags',
  'custom_fields',
  'archived',
  'ha_enabled',
  'service_interval_months',
  'service_next_due',
  'service_notes'
] as const;

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

function hydrateContext(itemIds: string[]): HydrateContext {
  const locations = new Map(getLocations().map((location) => [location.id, location]));
  const attachmentsByItem = new Map<string, Attachment[]>();
  if (itemIds.length) {
    const placeholders = itemIds.map(() => '?').join(', ');
    const rows = db
      .prepare(
        `SELECT * FROM attachments
         WHERE item_id IN (${placeholders}) AND service_record_id IS NULL
         ORDER BY created_at ASC, original_name ASC`
      )
      .all(...itemIds) as unknown as Array<Record<string, unknown>>;
    for (const row of rows) {
      const attachment = toAttachment(row);
      if (!attachment.item_id) continue;
      const list = attachmentsByItem.get(attachment.item_id) ?? [];
      list.push(attachment);
      attachmentsByItem.set(attachment.item_id, list);
    }
  }
  return {
    locations,
    attachmentsByItem,
    categories: categoryLookup(),
    signedOutByItem: signedOutSummary(itemIds)
  };
}

/**
 * Which hosts each item is installed in, with the host's own location.
 *
 * List rows need this to show "signed out to…": an installed part has no stock
 * and no stored location of its own, so without it the row looks homeless.
 */
function signedOutSummary(itemIds: string[]): Map<string, SignedOutHost[]> {
  const byItem = new Map<string, SignedOutHost[]>();
  if (!itemIds.length) return byItem;
  const placeholders = itemIds.map(() => '?').join(', ');
  const rows = db
    .prepare(
      `SELECT a.component_item_id AS component_item_id, a.host_item_id AS host_item_id,
              a.quantity AS quantity, h.name AS host_name, h.location_id AS host_location_id
       FROM item_allocations a
       JOIN items h ON h.id = a.host_item_id
       WHERE a.component_item_id IN (${placeholders})
       ORDER BY h.name COLLATE NOCASE ASC`
    )
    .all(...itemIds) as Array<{
    component_item_id: string;
    host_item_id: string;
    quantity: number;
    host_name: string;
    host_location_id: string | null;
  }>;

  const locations = new Map(getLocations().map((entry) => [entry.id, entry]));
  for (const row of rows) {
    const list = byItem.get(row.component_item_id) ?? [];
    const existing = list.find((entry) => entry.host_item_id === row.host_item_id);
    if (existing) {
      existing.quantity += Number(row.quantity);
    } else {
      list.push({
        host_item_id: row.host_item_id,
        host_name: row.host_name,
        quantity: Number(row.quantity),
        host_location: row.host_location_id
          ? (locations.get(row.host_location_id)?.path_label ?? null)
          : null
      });
    }
    byItem.set(row.component_item_id, list);
  }
  return byItem;
}

function getItemRow(id: string): ItemRow {
  const row = db.prepare('SELECT * FROM items WHERE id = ?').get(id) as unknown as ItemRow | undefined;
  if (!row) throw notFound('Item', id);
  return row;
}

export function listItems(params: ItemListParams = {}): ItemListResult {
  const where: string[] = [];
  const args: SqlValue[] = [];

  if (!params.include_archived) where.push('items.archived = 0');

  if (params.q?.trim()) {
    const tokens = params.q.trim().toLowerCase().split(/\s+/).slice(0, 8);
    for (const token of tokens) {
      const like = `%${escapeLike(token)}%`;
      where.push(`(
        items.name LIKE ? ESCAPE '\\' OR
        items.sku LIKE ? ESCAPE '\\' OR
        items.description LIKE ? ESCAPE '\\' OR
        items.category LIKE ? ESCAPE '\\' OR
        items.manufacturer LIKE ? ESCAPE '\\' OR
        items.mpn LIKE ? ESCAPE '\\' OR
        items.supplier LIKE ? ESCAPE '\\' OR
        items.notes LIKE ? ESCAPE '\\' OR
        items.tags LIKE ? ESCAPE '\\' OR
        items.custom_fields LIKE ? ESCAPE '\\'
      )`);
      args.push(like, like, like, like, like, like, like, like, like, like);
    }
  }

  if (params.category) {
    where.push('items.category = ? COLLATE NOCASE');
    args.push(params.category);
  }

  if (params.tag) {
    where.push('EXISTS (SELECT 1 FROM json_each(items.tags) WHERE json_each.value = ? COLLATE NOCASE)');
    args.push(params.tag);
  }

  if (params.location_id) {
    const ids =
      params.include_descendants === false
        ? [params.location_id]
        : getDescendantIds(params.location_id);
    if (ids.length === 0) {
      where.push('0 = 1');
    } else {
      const placeholders = ids.map(() => '?').join(', ');
      where.push(`(
        items.location_id IN (${placeholders}) OR
        EXISTS (
          SELECT 1 FROM item_stock s
          WHERE s.item_id = items.id AND s.location_id IN (${placeholders})
        )
      )`);
      args.push(...ids, ...ids);
    }
  }

  if (params.low_stock) {
    where.push('items.min_quantity > 0 AND items.quantity <= items.min_quantity');
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const sortMap: Record<string, string> = {
    name: 'items.name COLLATE NOCASE',
    category: 'items.category COLLATE NOCASE',
    quantity: 'items.quantity',
    updated_at: 'items.updated_at',
    created_at: 'items.created_at',
    value: '(COALESCE(items.price, 0) * items.quantity)'
  };
  const requestedSort = params.sort ?? 'name';
  const sortKey = requestedSort === 'value' && !pricingEnabled ? 'name' : requestedSort;
  const sort = sortMap[sortKey] ?? sortMap.name;
  const order = params.order === 'desc' ? 'DESC' : 'ASC';
  const limit = Math.max(1, Math.min(100000, params.limit ?? 50));
  const offset = Math.max(0, params.offset ?? 0);

  const totalRow = db
    .prepare(`SELECT COUNT(*) AS total FROM items ${whereSql}`)
    .get(...args) as unknown as { total: number };
  const total = Number(totalRow?.total ?? 0);

  const rows = db
    .prepare(
      `SELECT items.* FROM items ${whereSql}
       ORDER BY ${sort} ${order}, items.name COLLATE NOCASE ASC
       LIMIT ? OFFSET ?`
    )
    .all(...args, limit, offset) as unknown as ItemRow[];

  const ctx = hydrateContext(rows.map((row) => row.id));
  return { items: rows.map((row) => toItem(row, ctx)), total };
}

export function getItem(id: string): ItemDetail {
  const row = getItemRow(id);
  const ctx = hydrateContext([row.id]);
  const serviceRows = db
    .prepare(
      'SELECT * FROM service_records WHERE item_id = ? ORDER BY performed_at DESC, created_at DESC, rowid DESC'
    )
    .all(id) as unknown as Array<Record<string, unknown>>;

  const attachmentsByRecord = new Map<string, Attachment[]>();
  if (serviceRows.length) {
    const placeholders = serviceRows.map(() => '?').join(', ');
    const attachmentRows = db
      .prepare(
        `SELECT * FROM attachments
         WHERE service_record_id IN (${placeholders})
         ORDER BY created_at ASC, original_name ASC`
      )
      .all(...serviceRows.map((serviceRow) => String(serviceRow.id))) as unknown as Array<
      Record<string, unknown>
    >;
    for (const attachmentRow of attachmentRows) {
      const attachment = toAttachment(attachmentRow);
      if (!attachment.service_record_id) continue;
      const list = attachmentsByRecord.get(attachment.service_record_id) ?? [];
      list.push(attachment);
      attachmentsByRecord.set(attachment.service_record_id, list);
    }
  }

  return {
    ...toItem(row, ctx),
    stock: getItemStock(id),
    components: getHostComponents(id),
    assigned_to: getComponentHosts(id),
    movements: getItemMovements(id),
    service_records: serviceRows.map((serviceRow) =>
      toServiceRecord(serviceRow, attachmentsByRecord.get(String(serviceRow.id)) ?? [])
    )
  };
}

function ensureLocationExists(locationId: string | null | undefined): void {
  if (!locationId) return;
  const row = db.prepare('SELECT id FROM locations WHERE id = ?').get(locationId);
  if (!row) throw notFound('Location', locationId);
}

function ensureSkuAvailable(sku: string | null | undefined, excludeId?: string): void {
  if (!sku) return;
  const row = db
    .prepare('SELECT id FROM items WHERE sku = ? COLLATE NOCASE AND id <> ?')
    .get(sku, excludeId ?? '') as unknown as { id: string } | undefined;
  if (row) {
    throw conflict(`An item with SKU "${sku}" already exists`, { sku, existing_item_id: row.id });
  }
}

function normalizeTags(tags: string[] | undefined): string[] {
  if (!tags) return [];
  return Array.from(new Set(tags.map((tag) => tag.trim()).filter(Boolean))).slice(0, 100);
}

/**
 * When pricing is disabled, price and currency are ignored rather than deleted.
 * Existing values stay in the database and reappear if pricing is re-enabled.
 */
function withoutPricing(input: unknown): unknown {
  if (pricingEnabled || !input || typeof input !== 'object' || Array.isArray(input)) return input;
  const copy = { ...(input as Record<string, unknown>) };
  delete copy.price;
  delete copy.currency;
  return copy;
}

function serializeValue(column: (typeof itemColumns)[number], value: unknown): SqlValue {
  if (column === 'tags' || column === 'custom_fields') return JSON.stringify(value ?? (column === 'tags' ? [] : {}));
  if (column === 'archived' || column === 'ha_enabled') return value ? 1 : 0;
  if (typeof value === 'number') return value;
  if (value === undefined || value === null) return null;
  return String(value);
}

export function createItem(input: unknown): ItemDetail {
  const data = parseWith(itemCreateSchema, withoutPricing(input)) as ItemInput;
  ensureLocationExists(data.location_id);
  ensureSkuAvailable(data.sku);
  data.category = ensureCategory(data.category);

  const id = randomUUID();
  const now = nowIso();
  const quantity = data.quantity ?? 0;
  const values: SqlValue[] = [
    id,
    data.name,
    data.sku ?? null,
    data.description ?? null,
    data.category ?? null,
    quantity,
    data.unit || 'pcs',
    data.min_quantity ?? 0,
    data.location_id ?? null,
    data.manufacturer ?? null,
    data.mpn ?? null,
    data.supplier ?? null,
    data.supplier_url ?? null,
    data.price ?? null,
    data.currency || defaultCurrency,
    data.datasheet_url ?? null,
    data.notes ?? null,
    JSON.stringify(normalizeTags(data.tags)),
    JSON.stringify(data.custom_fields ?? {}),
    data.archived ? 1 : 0,
    data.ha_enabled ? 1 : 0,
    data.service_interval_months ?? null,
    data.service_next_due ?? null,
    data.service_notes ?? null,
    now,
    now
  ];

  transaction(() => {
    db.prepare(
      `INSERT INTO items (
        id, name, sku, description, category, quantity, unit, min_quantity, location_id,
        manufacturer, mpn, supplier, supplier_url, price, currency, datasheet_url, notes,
        tags, custom_fields, archived, ha_enabled, service_interval_months, service_next_due,
        service_notes, created_at, updated_at
      ) VALUES (${values.map(() => '?').join(', ')})`
    ).run(...values);
    if (quantity > 0) {
      addStock(id, data.location_id ?? null, quantity, {
        reason: 'initial',
        note: 'Initial stock level'
      });
    }
  });

  if (data.service_interval_months || data.service_next_due) requestServiceCalendarSync(id);

  return getItem(id);
}

export interface BulkUpdate {
  category?: string;
  supplier?: string;
  min_quantity?: string;
  add_tags?: string[];
  remove_tags?: string[];
}

/** Apply the same change to several items. Either every item changes or none do. */
export function bulkUpdateItems(ids: string[], update: BulkUpdate): number {
  const { add_tags: added = [], remove_tags: removed = [], ...fields } = update;
  const drop = new Set(removed.map((tag) => tag.toLowerCase()));
  const unique = [...new Set(ids)];
  transaction(() => {
    for (const id of unique) {
      const input: Record<string, unknown> = { ...fields };
      if (added.length || drop.size) {
        const kept = getItem(id).tags.filter((tag) => !drop.has(tag.toLowerCase()));
        const present = new Set(kept.map((tag) => tag.toLowerCase()));
        input.tags = [...kept, ...added.filter((tag) => !present.has(tag.toLowerCase()))];
      }
      updateItem(id, input);
    }
  });
  return unique.length;
}

export function updateItem(id: string, input: unknown): ItemDetail {
  const existing = getItemRow(id);
  const sanitized = withoutPricing(input);
  // With pricing disabled, a PATCH that only contains price/currency becomes a
  // no-op instead of failing the "at least one field" validation rule.
  if (
    !pricingEnabled &&
    sanitized &&
    typeof sanitized === 'object' &&
    !Array.isArray(sanitized) &&
    Object.keys(sanitized).length === 0
  ) {
    return getItem(id);
  }
  const data = parseWith(itemUpdateSchema, sanitized) as Record<string, unknown>;

  if ('location_id' in data) ensureLocationExists(data.location_id as string | null);
  if ('sku' in data) ensureSkuAvailable(data.sku as string | null, id);
  if ('category' in data) {
    data.category = ensureCategory(data.category as string | null | undefined);
  }

  const fields: string[] = [];
  const values: SqlValue[] = [];
  for (const column of itemColumns) {
    if (!(column in data)) continue;
    // Quantity and primary location are derived from the stock lots below.
    if (column === 'quantity' || column === 'location_id') continue;
    const value = data[column];
    if (column === 'tags') {
      fields.push('tags = ?');
      values.push(JSON.stringify(normalizeTags(value as string[])));
    } else if (column === 'unit') {
      fields.push('unit = ?');
      values.push(String(value || 'pcs'));
    } else if (column === 'currency') {
      fields.push('currency = ?');
      values.push(String(value || defaultCurrency));
    } else {
      fields.push(`${column} = ?`);
      values.push(serializeValue(column, value));
    }
  }

  const quantityChanged = 'quantity' in data && Number(data.quantity) !== Number(existing.quantity);
  const locationChanged =
    'location_id' in data &&
    ((data.location_id as string | null) ?? null) !== (existing.location_id ?? null);
  if (!fields.length && !quantityChanged && !locationChanged) return getItem(id);

  const targetLocation = 'location_id' in data
    ? ((data.location_id as string | null) ?? null)
    : (existing.location_id ?? null);

  fields.push('updated_at = ?');
  values.push(nowIso(), id);

  transaction(() => {
    db.prepare(`UPDATE items SET ${fields.join(', ')} WHERE id = ?`).run(...values);
    if (locationChanged) {
      moveAllStock(id, targetLocation, {
        reason: 'moved',
        note: 'Location changed while editing the item'
      });
    }
    if (quantityChanged) {
      adjustItemStock(id, {
        set: Number(data.quantity),
        location_id: targetLocation,
        reason: 'correction',
        note: 'Quantity changed while editing the item'
      });
    }
  });

  if (
    'service_interval_months' in data ||
    'service_next_due' in data ||
    'service_notes' in data ||
    'name' in data ||
    'sku' in data ||
    'location_id' in data
  ) {
    requestServiceCalendarSync(id);
  }

  return getItem(id);
}

export function deleteItem(id: string): void {
  getItemRow(id);
  ensureItemCanBeDeleted(id);
  // Remove the calendar event before the row (and its calendar mapping) is
  // deleted. The function reads the mapping synchronously, then talks to Home
  // Assistant in the background.
  deleteServiceCalendarEvent(id);
  const attachments = db
    .prepare('SELECT filename FROM attachments WHERE item_id = ?')
    .all(id) as unknown as Array<{ filename: string }>;
  db.prepare('DELETE FROM items WHERE id = ?').run(id);
  for (const attachment of attachments) {
    try {
      rmSync(path.join(uploadDir, attachment.filename), { force: true });
    } catch {
      // a missing file should not block deletion
    }
  }
}

export function adjustStock(id: string, input: unknown): ItemDetail {
  const data = parseWith(stockAdjustSchema, input);
  getItemRow(id);
  adjustItemStock(id, {
    delta: data.delta,
    set: data.set,
    location_id: data.location_id,
    reason: data.reason ?? null,
    note: data.note ?? null
  });
  return getItem(id);
}

export interface BulkResult {
  created: ItemDetail[];
  errors: Array<{ index: number; code: string; message: string; details?: unknown }>;
}

export function bulkCreateItems(inputs: unknown[]): BulkResult {
  const created: ItemDetail[] = [];
  const errors: BulkResult['errors'] = [];
  inputs.forEach((input, index) => {
    try {
      created.push(createItem(input));
    } catch (error) {
      if (error instanceof ApiError) {
        errors.push({ index, code: error.code, message: error.message, details: error.details });
      } else {
        errors.push({
          index,
          code: 'internal_error',
          message: error instanceof Error ? error.message : 'Unknown error'
        });
      }
    }
  });
  return { created, errors };
}

export function exportAll() {
  const items = listItems({ include_archived: true, limit: 100000, sort: 'created_at', order: 'asc' }).items;
  const locations = getLocations();
  const locationById = new Map(locations.map((location) => [location.id, location]));
  const attachments = (
    db.prepare('SELECT * FROM attachments ORDER BY created_at ASC').all() as unknown as Array<
      Record<string, unknown>
    >
  ).map(toAttachment);
  const movements = (
    db.prepare('SELECT * FROM stock_movements ORDER BY created_at ASC').all() as unknown as Array<
      Record<string, unknown>
    >
  ).map((row) => toMovement(row, locationById));
  const attachmentsByRecord = new Map<string, Attachment[]>();
  for (const attachment of attachments) {
    if (!attachment.service_record_id) continue;
    const list = attachmentsByRecord.get(attachment.service_record_id) ?? [];
    list.push(attachment);
    attachmentsByRecord.set(attachment.service_record_id, list);
  }
  const serviceRecords = (
    db.prepare('SELECT * FROM service_records ORDER BY created_at ASC').all() as unknown as Array<
      Record<string, unknown>
    >
  ).map((row) => toServiceRecord(row, attachmentsByRecord.get(String(row.id)) ?? []));
  return {
    exported_at: nowIso(),
    schema_version: 4,
    categories: listCategories(),
    locations,
    items,
    stock: listAllStock(),
    allocations: getAllAllocations(),
    attachments,
    movements,
    service_records: serviceRecords
  };
}

export function itemSummaryCounts() {
  const row = db
    .prepare(
      `SELECT
        COUNT(*) AS item_count,
        COALESCE(SUM(quantity), 0) AS total_units,
        COALESCE(SUM(CASE WHEN price IS NOT NULL THEN price * quantity ELSE 0 END), 0) AS total_value,
        COALESCE(SUM(CASE WHEN min_quantity > 0 AND quantity <= min_quantity THEN 1 ELSE 0 END), 0) AS low_stock_count
       FROM items WHERE archived = 0`
    )
    .get() as unknown as {
    item_count: number;
    total_units: number;
    total_value: number;
    low_stock_count: number;
  };
  return {
    item_count: Number(row.item_count),
    total_units: Number(row.total_units),
    total_value: pricingEnabled ? round2(Number(row.total_value)) : null,
    low_stock_count: Number(row.low_stock_count)
  };
}

export function getItemAttachments(id: string): Attachment[] {
  const rows = db
    .prepare(
      'SELECT * FROM attachments WHERE item_id = ? AND service_record_id IS NULL ORDER BY created_at ASC'
    )
    .all(id) as unknown as Array<Record<string, unknown>>;
  return rows.map(toAttachment);
}

/** Lightweight item list for component and host pickers. */
export function listItemChoices(): ItemRef[] {
  const rows = db
    .prepare(
      `SELECT id, name, sku, unit FROM items
       WHERE archived = 0
       ORDER BY name COLLATE NOCASE ASC`
    )
    .all() as unknown as Array<{ id: string; name: string; sku: string | null; unit: string }>;
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    sku: row.sku,
    unit: row.unit
  }));
}

export type { Item };
