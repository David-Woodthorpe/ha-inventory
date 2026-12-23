import { fail, redirect } from '@sveltejs/kit';
import { createAttachment, deleteAttachment, getAttachment } from '$lib/server/attachments';
import { syncServiceCalendarOnce } from '$lib/server/calendar';
import { serviceCalendarEnabled, serviceCalendarEntity } from '$lib/server/config';
import { ApiError, loadOrError } from '$lib/server/errors';
import { adjustStock, deleteItem, getItem, listItemChoices, updateItem } from '$lib/server/items';
import { drawerMapFor } from '$lib/server/layout';
import { rackMountForItem } from '$lib/server/rack';
import { getLocations } from '$lib/server/locations';
import { todayDate } from '$lib/server/serialize';
import {
  createServiceRecord,
  deleteServiceRecord,
  updateServiceRecord
} from '$lib/server/service';
import { returnAllocation, signOutComponent, transferStock } from '$lib/server/stock';

export function load({ params }: { params: { id: string } }) {
  const item = loadOrError(() => getItem(params.id));
  const locations = getLocations();
  const byId = new Map(locations.map((location) => [location.id, location]));
  const location = item.location_id ? byId.get(item.location_id) : undefined;
  // An item is only published when its own toggle is on and every location in
  // its path is published. Null means the item has no location.
  const locationPublished = location
    ? location.path_ids.every((id) => byId.get(id)?.ha_enabled)
    : null;
  // Where each lot physically sits, for the little drawer maps on the page.
  const maps = new Map<string, { drawerMap: NonNullable<ReturnType<typeof drawerMapFor>>; highlight: string[] }>();
  for (const lot of item.stock) {
    if (!lot.location_id || lot.quantity <= 0) continue;
    const map = drawerMapFor(lot.location_id);
    if (!map) continue;
    const entry = maps.get(map.drawer.id) ?? { drawerMap: map, highlight: [] };
    if (!entry.highlight.includes(lot.location_id)) entry.highlight.push(lot.location_id);
    maps.set(map.drawer.id, entry);
  }

  return {
    item,
    drawerMaps: Array.from(maps.values()).map((entry) => ({
      ...entry.drawerMap,
      highlight: entry.highlight
    })),
    rackMount: rackMountForItem(item.id),
    items: listItemChoices(),
    locations,
    locationPublished,
    serviceCalendarEnabled,
    serviceCalendarEntity,
    today: todayDate()
  };
}

function actionFailure(error: unknown) {
  if (error instanceof ApiError) {
    return fail(error.status >= 400 && error.status < 600 ? error.status : 400, {
      error: error.message
    });
  }
  throw error;
}

export const actions = {
  adjust: async ({ request, params }: { request: Request; params: { id: string } }) => {
    const form = await request.formData();
    try {
      adjustStock(params.id, {
        delta: form.get('delta'),
        set: form.get('set'),
        location_id: form.get('location_id'),
        reason: form.get('reason'),
        note: form.get('note')
      });
      return { success: 'Stock updated' };
    } catch (error) {
      return actionFailure(error);
    }
  },

  transfer: async ({ request, params }: { request: Request; params: { id: string } }) => {
    const form = await request.formData();
    try {
      transferStock(params.id, {
        from_location_id: form.get('from_location_id'),
        to_location_id: form.get('to_location_id'),
        quantity: form.get('quantity'),
        note: form.get('note')
      });
      return { success: 'Stock transferred' };
    } catch (error) {
      return actionFailure(error);
    }
  },

  signOut: async ({ request, params }: { request: Request; params: { id: string } }) => {
    const form = await request.formData();
    try {
      const source = String(form.get('source_location_id') ?? '').trim();
      signOutComponent({
        component_item_id: form.get('component_item_id'),
        host_item_id: params.id,
        quantity: form.get('quantity'),
        ...(source ? { source_location_id: source } : {}),
        note: form.get('note')
      });
      return { success: 'Component signed out' };
    } catch (error) {
      return actionFailure(error);
    }
  },

  returnComponent: async ({ request, params }: { request: Request; params: { id: string } }) => {
    const form = await request.formData();
    try {
      returnAllocation(
        String(form.get('allocation_id') ?? ''),
        {
          quantity: form.get('quantity'),
          note: form.get('note')
        },
        params.id
      );
      return { success: 'Component returned to stock' };
    } catch (error) {
      return actionFailure(error);
    }
  },

  upload: async ({ request, params }: { request: Request; params: { id: string } }) => {
    const form = await request.formData();
    form.set('item_id', params.id);
    form.delete('location_id');
    try {
      const attachment = await createAttachment(form);
      return { success: attachment.kind === 'photo' ? 'Photo uploaded' : 'Document uploaded' };
    } catch (error) {
      return actionFailure(error);
    }
  },

  deleteAttachment: async ({ request, params }: { request: Request; params: { id: string } }) => {
    const form = await request.formData();
    const id = String(form.get('id') ?? '');
    try {
      const attachment = getAttachment(id);
      if (attachment.item_id !== params.id) {
        throw new ApiError(404, 'not_found', 'Attachment does not belong to this item');
      }
      await deleteAttachment(id);
      return { success: 'Attachment deleted' };
    } catch (error) {
      return actionFailure(error);
    }
  },

  addService: async ({ request, params }: { request: Request; params: { id: string } }) => {
    const form = await request.formData();
    try {
      const record = createServiceRecord(params.id, {
        performed_at: form.get('performed_at'),
        notes: form.get('notes'),
        cost: form.get('cost'),
        currency: form.get('currency')
      });

      const files = form
        .getAll('files')
        .filter((entry): entry is File => entry instanceof File && entry.size > 0);
      for (const file of files) {
        const upload = new FormData();
        upload.set('file', file);
        upload.set('item_id', params.id);
        upload.set('service_record_id', record.id);
        upload.set('kind', file.type.startsWith('image/') ? 'photo' : 'document');
        upload.set('caption', file.name);
        await createAttachment(upload);
      }

      return {
        success:
          files.length > 0
            ? `Service logged with ${files.length} file${files.length === 1 ? '' : 's'}`
            : 'Service logged'
      };
    } catch (error) {
      return actionFailure(error);
    }
  },

  updateService: async ({ request, params }: { request: Request; params: { id: string } }) => {
    const form = await request.formData();
    try {
      updateServiceRecord(params.id, String(form.get('record_id') ?? ''), {
        performed_at: form.get('performed_at'),
        notes: form.get('notes'),
        cost: form.get('cost'),
        currency: form.get('currency')
      });
      return { success: 'Service record updated' };
    } catch (error) {
      return actionFailure(error);
    }
  },

  deleteService: async ({ request, params }: { request: Request; params: { id: string } }) => {
    const form = await request.formData();
    try {
      deleteServiceRecord(params.id, String(form.get('record_id') ?? ''));
      return { success: 'Service record deleted' };
    } catch (error) {
      return actionFailure(error);
    }
  },

  syncCalendar: async ({ params }: { params: { id: string } }) => {
    try {
      await syncServiceCalendarOnce(params.id);
      return { success: 'Service calendar synchronised' };
    } catch (error) {
      return {
        error:
          error instanceof Error ? error.message : 'Could not synchronise the service calendar'
      };
    }
  },

  archive: async ({ params }: { params: { id: string } }) => {
    const item = getItem(params.id);
    updateItem(params.id, { archived: !item.archived });
    return { success: item.archived ? 'Item restored' : 'Item archived' };
  },

  toggleHomeAssistant: async ({ params }: { params: { id: string } }) => {
    const item = getItem(params.id);
    updateItem(params.id, { ha_enabled: !item.ha_enabled });
    return {
      success: item.ha_enabled
        ? 'Item is no longer published to Home Assistant'
        : 'Item will be published to Home Assistant'
    };
  },

  delete: async ({ params }: { params: { id: string } }) => {
    try {
      deleteItem(params.id);
    } catch (error) {
      return actionFailure(error);
    }
    redirect(303, '/items');
  }
};
