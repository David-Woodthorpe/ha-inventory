import { fail } from '@sveltejs/kit';
import { ApiError } from '$lib/server/errors';
import { bulkUpdateItems, listItems, type BulkUpdate } from '$lib/server/items';
import { getCategories, getTags } from '$lib/server/meta';
import { getLocations } from '$lib/server/locations';
import { readItemFilters } from '$lib/server/item-filters';
import { bulkMoveStock } from '$lib/server/stock';

export function load({ url }: { url: URL }) {
  const params = url.searchParams;
  const { filters, query } = readItemFilters(params);
  const { q, category, tag, location, low, archived } = filters;
  const page = Math.max(1, Math.floor(Number(params.get('page') ?? '1')) || 1);
  const limit = 50;

  const result = listItems({
    ...query,
    limit,
    offset: (page - 1) * limit
  });

  return {
    items: result.items,
    total: result.total,
    page,
    limit,
    filters,
    filtered: Boolean(q || category || tag || location || low || archived),
    options: {
      categories: getCategories().filter((category) => category.count > 0),
      tags: getTags(),
      locations: getLocations()
    }
  };
}

const splitTags = (value: string) =>
  value
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean);

export const actions = {
  // Change the same details on every selected item. Empty fields are left alone.
  update: async ({ request }: { request: Request }) => {
    const form = await request.formData();
    const text = (name: string) => String(form.get(name) ?? '').trim();
    const itemIds = form.getAll('item_ids').map(String).filter(Boolean);
    if (!itemIds.length) return fail(400, { error: 'Select at least one item to edit' });

    const update: BulkUpdate = {};
    if (text('category')) update.category = text('category');
    if (text('supplier')) update.supplier = text('supplier');
    if (text('min_quantity')) update.min_quantity = text('min_quantity');
    if (text('add_tags')) update.add_tags = splitTags(text('add_tags'));
    if (text('remove_tags')) update.remove_tags = splitTags(text('remove_tags'));
    if (!Object.keys(update).length) {
      return fail(400, { error: 'Fill in at least one field to change' });
    }

    try {
      const count = bulkUpdateItems(itemIds, update);
      return { success: `${count} item${count === 1 ? '' : 's'} updated` };
    } catch (error) {
      if (error instanceof ApiError) {
        const issues = Array.isArray(error.details)
          ? (error.details as Array<{ field: string; message: string }>)
          : [];
        const reason = issues.map((issue) => `${issue.field}: ${issue.message}`).join('; ');
        return fail(error.status, {
          error: `Nothing was changed. ${reason || error.message}`
        });
      }
      throw error;
    }
  },

  // Move every selected item's stock to one location. This is the batch
  // equivalent of editing an item's location, which consolidates its lots.
  move: async ({ request }: { request: Request }) => {
    const form = await request.formData();
    const itemIds = form
      .getAll('item_ids')
      .map((value) => String(value).trim())
      .filter(Boolean);
    const toLocationId = String(form.get('to_location_id') ?? '').trim();

    if (!itemIds.length) {
      return fail(400, { error: 'Select at least one item to move' });
    }
    if (!toLocationId) {
      return fail(400, { error: 'Choose a destination location' });
    }

    try {
      const result = bulkMoveStock({
        item_ids: itemIds,
        to_location_id: toLocationId,
        note: form.get('note')
      });

      const movedText = `${result.moved.length} item${result.moved.length === 1 ? '' : 's'} moved`;
      if (result.errors.length) {
        return fail(400, {
          error: `${result.errors.length} could not be moved: ${result.errors
            .slice(0, 3)
            .map((entry) => entry.message)
            .join('; ')}`,
          success: result.moved.length ? movedText : undefined
        });
      }
      return { success: movedText };
    } catch (error) {
      if (error instanceof ApiError) {
        return fail(error.status >= 400 && error.status < 600 ? error.status : 400, {
          error: error.message
        });
      }
      throw error;
    }
  }
};
