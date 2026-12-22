import { fail, redirect } from '@sveltejs/kit';
import { createAttachment, deleteAttachment, getAttachment, listAttachments } from '$lib/server/attachments';
import { ApiError } from '$lib/server/errors';
import { listItems } from '$lib/server/items';
import { deleteLocation, getLocation, getLocationForPage, getLocations, updateLocation } from '$lib/server/locations';

export function load({ params }: { params: { id: string } }) {
  const location = getLocationForPage(params.id);
  const allLocations = getLocations();
  const children = allLocations.filter((entry) => entry.parent_id === location.id);
  const ancestorsEnabled = location.path_ids
    .slice(0, -1)
    .every((id) => allLocations.find((entry) => entry.id === id)?.ha_enabled);
  const itemResult = listItems({
    location_id: location.id,
    include_descendants: true,
    limit: 1000
  });
  const items = itemResult.items;
  const attachments = listAttachments({ location_id: location.id });
  const parent = location.parent_id ? getLocation(location.parent_id) : null;
  return {
    location,
    parent,
    children,
    ancestorsEnabled,
    items,
    itemTotal: itemResult.total,
    photos: attachments.filter((attachment) => attachment.kind === 'photo'),
    documents: attachments.filter((attachment) => attachment.kind === 'document')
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
  upload: async ({ request, params }: { request: Request; params: { id: string } }) => {
    const form = await request.formData();
    form.set('location_id', params.id);
    form.delete('item_id');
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
      if (attachment.location_id !== params.id) {
        throw new ApiError(404, 'not_found', 'Attachment does not belong to this location');
      }
      await deleteAttachment(id);
      return { success: 'Attachment deleted' };
    } catch (error) {
      return actionFailure(error);
    }
  },

  toggleStaging: async ({ params }: { params: { id: string } }) => {
    const location = getLocation(params.id);
    updateLocation(params.id, { is_staging: !location.is_staging });
    return {
      success: location.is_staging
        ? `“${location.name}” is no longer the unsorted area`
        : `“${location.name}” is now the unsorted area, shown on every drawer map`
    };
  },

  toggleHomeAssistant: async ({ params }: { params: { id: string } }) => {
    const location = getLocation(params.id);
    updateLocation(params.id, { ha_enabled: !location.ha_enabled });
    return {
      success: location.ha_enabled
        ? 'Location and its sublocations are no longer published to Home Assistant'
        : 'Location will be published to Home Assistant'
    };
  },

  delete: async ({ params }: { params: { id: string } }) => {
    try {
      deleteLocation(params.id);
      redirect(303, '/locations');
    } catch (error) {
      if (error instanceof ApiError) {
        return fail(error.status === 409 ? 409 : 400, { error: error.message });
      }
      throw error;
    }
  }
};
