import { randomUUID } from 'node:crypto';
import {
  copyFileSync,
  createReadStream,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync
} from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { DatabaseSync } from 'node:sqlite';
import { dataDir, databaseFile, maxBackupBytes, maxUploadBytes, uploadDir } from './config';
import { closeDatabase, db, latestSchemaVersion, reopenDatabase } from './db';
import { ApiError, badRequest } from './errors';
import {
  readZipDirectory,
  readZipEntryData,
  writeZipFile,
  type ZipEntryInfo,
  type ZipReadLimits,
  type ZipWriteEntry
} from './zip';

const REQUIRED_COLUMNS: Record<string, string[]> = {
  locations: [
    'id',
    'name',
    'parent_id',
    'description',
    'code',
    'sort_order',
    'created_at',
    'updated_at'
  ],
  items: [
    'id',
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
    'created_at',
    'updated_at'
  ],
  attachments: [
    'id',
    'item_id',
    'location_id',
    'kind',
    'filename',
    'original_name',
    'mime_type',
    'size',
    'caption',
    'created_at'
  ],
  stock_movements: ['id', 'item_id', 'delta', 'reason', 'note', 'created_at'],
  schema_migrations: ['version', 'applied_at']
};

const REQUIRED_TABLES = Object.keys(REQUIRED_COLUMNS);

const maxAcceptedBackupBytes = Math.max(maxUploadBytes, maxBackupBytes);
const zipLimits: ZipReadLimits = {
  maxEntries: 50000,
  maxEntryBytes: maxBackupBytes,
  maxTotalBytes: maxBackupBytes * 2
};

export interface RestoreResult {
  size: number;
  schema_version: number;
  item_count: number;
  location_count: number;
  attachment_count: number;
}

function backupFilename(date = new Date()): string {
  const stamp = date.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  return `inventory-backup-${stamp}.zip`;
}

function removeSqliteFiles(file: string): void {
  for (const candidate of [file, `${file}-wal`, `${file}-shm`]) {
    rmSync(candidate, { force: true });
  }
}

function validateDatabaseFile(file: string): void {
  let connection: DatabaseSync | undefined;
  try {
    connection = new DatabaseSync(file, { readOnly: true });

    const integrity = connection.prepare('PRAGMA integrity_check').all() as Array<
      Record<string, unknown>
    >;
    const integrityValue = integrity.length === 1 ? Object.values(integrity[0])[0] : undefined;
    if (integrityValue !== 'ok') {
      throw badRequest('The uploaded database failed SQLite integrity checks.');
    }

    const tableRows = connection
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all() as Array<{ name: string }>;
    const tables = new Set(tableRows.map((row) => row.name));
    const missing = REQUIRED_TABLES.filter((table) => !tables.has(table));
    if (missing.length > 0) {
      throw badRequest(
        `This does not look like an Inventory database. Missing tables: ${missing.join(', ')}.`
      );
    }

    for (const [table, requiredColumns] of Object.entries(REQUIRED_COLUMNS)) {
      const columnRows = connection.prepare(`PRAGMA table_info(${table})`).all() as Array<{
        name: string;
      }>;
      const present = new Set(columnRows.map((column) => column.name));
      const missingColumns = requiredColumns.filter((column) => !present.has(column));
      if (missingColumns.length > 0) {
        throw badRequest(
          `The uploaded database has an incompatible "${table}" table. Missing columns: ${missingColumns.join(', ')}.`
        );
      }
    }

    const versionRow = connection
      .prepare('SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations')
      .get() as { version: number } | undefined;
    const version = Number(versionRow?.version ?? 0);
    if (!Number.isInteger(version) || version < 1) {
      throw badRequest('The uploaded database does not contain a valid Inventory schema version.');
    }
    if (version > latestSchemaVersion) {
      throw badRequest(
        `The backup was created by a newer version of Inventory (schema ${version}); this server supports up to schema ${latestSchemaVersion}.`
      );
    }

    const foreignKeyIssues = connection.prepare('PRAGMA foreign_key_check').all();
    if (foreignKeyIssues.length > 0) {
      throw badRequest('The uploaded database contains invalid references between tables.');
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw badRequest('The uploaded file is not a valid SQLite database.');
  } finally {
    try {
      connection?.close();
    } catch {
      // ignore close failures while validating
    }
  }
}

function restoredDatabaseStats(size: number): RestoreResult {
  const count = (table: string) =>
    Number(
      (
        db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as unknown as {
          count: number;
        }
      ).count
    );

  return {
    size,
    schema_version: latestSchemaVersion,
    item_count: count('items'),
    location_count: count('locations'),
    attachment_count: count('attachments')
  };
}

/**
 * Create a consistent standalone SQLite snapshot with VACUUM INTO, pack it
 * together with every file in uploads/ into a ZIP, and stream that archive.
 * Both temporary files are removed once the response stream closes.
 */
export function backupResponse(): Response {
  const token = randomUUID();
  const databasePath = path.join(dataDir, `.backup-${token}.db`);
  const archivePath = path.join(dataDir, `.backup-${token}.zip`);
  const cleanupDatabase = () => {
    try {
      rmSync(databasePath, { force: true });
    } catch {
      // ignore cleanup failures
    }
  };
  const cleanupArchive = () => {
    try {
      rmSync(archivePath, { force: true });
    } catch {
      // ignore cleanup failures
    }
  };

  try {
    db.prepare('VACUUM INTO ?').run(databasePath);

    const entries: ZipWriteEntry[] = [
      { name: 'inventory.db', filePath: databasePath, mtime: statSync(databasePath).mtime }
    ];
    let uploadEntries: import('node:fs').Dirent[];
    try {
      uploadEntries = readdirSync(uploadDir, { withFileTypes: true });
    } catch {
      uploadEntries = [];
    }
    for (const entry of uploadEntries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (!entry.isFile()) continue;
      const filePath = path.join(uploadDir, entry.name);
      try {
        const info = statSync(filePath);
        if (!info.isFile()) continue;
        entries.push({ name: `uploads/${entry.name}`, filePath, mtime: info.mtime });
      } catch {
        // a file removed while the backup is being prepared has nothing to copy
      }
    }

    writeZipFile(archivePath, entries);
    cleanupDatabase();

    const info = statSync(archivePath);
    const stream = createReadStream(archivePath);
    stream.once('close', cleanupArchive);
    stream.once('error', cleanupArchive);

    const body = Readable.toWeb(stream) as unknown as ReadableStream;
    return new Response(body, {
      headers: {
        'content-type': 'application/zip',
        'content-length': String(info.size),
        'content-disposition': `attachment; filename="${backupFilename()}"`,
        'cache-control': 'no-store'
      }
    });
  } catch (error) {
    cleanupDatabase();
    cleanupArchive();
    throw error;
  }
}

function isZipBuffer(buffer: Uint8Array): boolean {
  if (buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) return false;
  const pair = (buffer[2] << 8) | buffer[3];
  return pair === 0x0304 || pair === 0x0506 || pair === 0x0708;
}

/**
 * Replace the live database (and optionally the uploads directory) with
 * prepared files, keeping a safety copy of both so a failure rolls back.
 */
function restorePrepared(options: {
  token: string;
  sourceDatabase: string;
  sourceUploads?: string;
  size: number;
}): RestoreResult {
  const { token, sourceDatabase, sourceUploads, size } = options;
  const safetyDatabase = path.join(dataDir, `.pre-restore-${token}.db`);
  const safetyUploads = path.join(dataDir, `.pre-restore-uploads-${token}`);

  db.prepare('VACUUM INTO ?').run(safetyDatabase);

  let closed = false;
  let uploadsMoved = false;
  let uploadsSwapped = false;
  let rollbackFailed = false;
  try {
    closeDatabase();
    closed = true;

    removeSqliteFiles(databaseFile);
    copyFileSync(sourceDatabase, databaseFile);

    if (sourceUploads) {
      if (existsSync(uploadDir)) {
        renameSync(uploadDir, safetyUploads);
        uploadsMoved = true;
      }
      renameSync(sourceUploads, uploadDir);
      uploadsSwapped = true;
    }

    reopenDatabase();
    return restoredDatabaseStats(size);
  } catch (error) {
    if (closed) {
      try {
        if (uploadsSwapped) {
          rmSync(uploadDir, { recursive: true, force: true });
          uploadsSwapped = false;
        }
        if (uploadsMoved && existsSync(safetyUploads)) {
          renameSync(safetyUploads, uploadDir);
          uploadsMoved = false;
        }
        removeSqliteFiles(databaseFile);
        if (existsSync(safetyDatabase)) copyFileSync(safetyDatabase, databaseFile);
        reopenDatabase();
      } catch (rollbackError) {
        rollbackFailed = true;
        console.error('[backup] restore rollback failed', rollbackError);
      }
    }
    throw new ApiError(
      500,
      'restore_failed',
      'The backup could not be restored. The previous database and files were kept.',
      error instanceof Error ? { reason: error.message } : undefined
    );
  } finally {
    if (!rollbackFailed) {
      rmSync(safetyDatabase, { force: true });
      rmSync(safetyUploads, { recursive: true, force: true });
    }
  }
}

async function restoreSqliteBuffer(buffer: Uint8Array): Promise<RestoreResult> {
  const token = randomUUID();
  const uploadPath = path.join(dataDir, `.restore-${token}.db`);

  await writeFile(uploadPath, buffer);
  try {
    validateDatabaseFile(uploadPath);
    return restorePrepared({
      token,
      sourceDatabase: uploadPath,
      size: buffer.byteLength
    });
  } finally {
    rmSync(uploadPath, { force: true });
  }
}

async function readZipEntry(
  buffer: Buffer,
  entry: ZipEntryInfo
): Promise<Buffer> {
  try {
    return readZipEntryData(buffer, entry, maxBackupBytes);
  } catch (error) {
    throw badRequest(error instanceof Error ? error.message : 'The backup ZIP could not be read.');
  }
}

async function restoreZipBuffer(buffer: Buffer): Promise<RestoreResult> {
  const token = randomUUID();
  const extractDir = path.join(dataDir, `.restore-${token}`);
  const databasePath = path.join(extractDir, 'inventory.db');
  const uploadsPath = path.join(extractDir, 'uploads');
  mkdirSync(uploadsPath, { recursive: true });

  try {
    let entries: ZipEntryInfo[];
    try {
      entries = readZipDirectory(buffer, zipLimits);
    } catch (error) {
      throw badRequest(error instanceof Error ? error.message : 'The uploaded file is not a valid ZIP backup.');
    }

    let hasDatabase = false;
    const uploadNames = new Set<string>();
    for (const entry of entries) {
      if (entry.isDirectory) {
        if (entry.name === 'uploads/') continue;
        throw badRequest(`The backup ZIP contains an unexpected folder: ${entry.name}`);
      }

      if (entry.name === 'inventory.db') {
        if (hasDatabase) {
          throw badRequest('The backup ZIP contains more than one inventory.db.');
        }
        await writeFile(databasePath, await readZipEntry(buffer, entry));
        hasDatabase = true;
        continue;
      }

      if (entry.name.startsWith('uploads/')) {
        const fileName = entry.name.slice('uploads/'.length);
        if (!fileName || fileName.includes('/') || fileName === '.' || fileName === '..') {
          throw badRequest(`The backup ZIP contains an unexpected file: ${entry.name}`);
        }
        if (uploadNames.has(fileName)) {
          throw badRequest(`The backup ZIP contains duplicate upload "${fileName}".`);
        }
        uploadNames.add(fileName);
        await writeFile(path.join(uploadsPath, fileName), await readZipEntry(buffer, entry));
        continue;
      }

      throw badRequest(`The backup ZIP contains an unexpected file: ${entry.name}`);
    }

    if (!hasDatabase) {
      throw badRequest('The backup ZIP does not contain inventory.db.');
    }

    validateDatabaseFile(databasePath);
    return restorePrepared({
      token,
      sourceDatabase: databasePath,
      sourceUploads: uploadsPath,
      size: statSync(databasePath).size
    });
  } finally {
    rmSync(extractDir, { recursive: true, force: true });
  }
}

async function restoreDatabaseBuffer(buffer: Buffer): Promise<RestoreResult> {
  if (buffer.byteLength === 0) {
    throw badRequest('The uploaded backup file is empty.');
  }

  if (isZipBuffer(buffer)) {
    if (buffer.byteLength > maxBackupBytes) {
      throw new ApiError(
        413,
        'file_too_large',
        `The backup archive is too large. The limit is ${Math.round(maxBackupBytes / (1024 * 1024))} MB.`
      );
    }
    return restoreZipBuffer(buffer);
  }

  if (buffer.byteLength > maxUploadBytes) {
    throw new ApiError(
      413,
      'file_too_large',
      `The database file is too large. The limit is ${Math.round(maxUploadBytes / (1024 * 1024))} MB.`
    );
  }
  return restoreSqliteBuffer(buffer);
}

export async function restoreDatabaseFile(file: File | null): Promise<RestoreResult> {
  if (!(file instanceof File) || file.size === 0) {
    throw badRequest('Attach a non-empty backup file (.zip or .db) using the "file" field.');
  }
  if (file.size > maxAcceptedBackupBytes) {
    throw new ApiError(
      413,
      'file_too_large',
      `The backup file is too large. The limit is ${Math.round(maxAcceptedBackupBytes / (1024 * 1024))} MB.`
    );
  }
  return restoreDatabaseBuffer(Buffer.from(await file.arrayBuffer()));
}

export async function restoreFromRequest(request: Request): Promise<RestoreResult> {
  const contentType = (request.headers.get('content-type') ?? '').toLowerCase();

  if (contentType.includes('multipart/form-data')) {
    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      throw badRequest('Send the backup as multipart/form-data using the "file" field.');
    }
    const file = form.get('file');
    return restoreDatabaseFile(file instanceof File ? file : null);
  }

  const contentLength = Number(request.headers.get('content-length') ?? '');
  if (Number.isFinite(contentLength) && contentLength > maxAcceptedBackupBytes) {
    throw new ApiError(
      413,
      'file_too_large',
      `The backup file is too large. The limit is ${Math.round(maxAcceptedBackupBytes / (1024 * 1024))} MB.`
    );
  }

  let buffer: Buffer;
  try {
    buffer = Buffer.from(await request.arrayBuffer());
  } catch {
    throw badRequest('The request body must be a SQLite database or ZIP backup file.');
  }
  return restoreDatabaseBuffer(buffer);
}
