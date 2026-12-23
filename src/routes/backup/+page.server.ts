import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fail } from '@sveltejs/kit';
import { restoreDatabaseFile } from '$lib/server/backup';
import { apiKey, databaseFile, uploadDir } from '$lib/server/config';
import { ApiError } from '$lib/server/errors';
import { getStats } from '$lib/server/meta';

function scanUploads(): { files: number; size: number } {
  let files = 0;
  let size = 0;
  try {
    for (const entry of readdirSync(uploadDir, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      try {
        const info = statSync(path.join(uploadDir, entry.name));
        if (info.isFile()) {
          files += 1;
          size += info.size;
        }
      } catch {
        // ignore files that disappear while the page is being loaded
      }
    }
  } catch {
    // the uploads directory is created on startup; treat a missing one as empty
  }
  return { files, size };
}

export function load() {
  let size = 0;
  let modified: string | null = null;
  try {
    const info = statSync(databaseFile);
    size = info.size;
    modified = info.mtime.toISOString();
  } catch {
    // the database is created on startup; treat a missing file as empty info
  }

  return {
    database: { name: 'inventory.db', size, modified },
    uploads: scanUploads(),
    stats: getStats(),
    apiKeyEnabled: Boolean(apiKey)
  };
}

export const actions = {
  restore: async ({ request }: { request: Request }) => {
    const form = await request.formData();
    if (form.get('confirm') !== 'yes') {
      return fail(400, { error: 'Confirm that you want to replace the current data.' });
    }

    const file = form.get('file');
    if (!(file instanceof File)) {
      return fail(400, { error: 'Choose a backup file (.zip or .db) to restore.' });
    }

    try {
      const result = await restoreDatabaseFile(file);
      return { success: 'Backup restored successfully.', result };
    } catch (error) {
      if (error instanceof ApiError) {
        return fail(error.status, { error: error.message });
      }
      throw error;
    }
  }
};
