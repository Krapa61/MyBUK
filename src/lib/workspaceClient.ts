import { getWorkspaceAccessToken } from './firebase';
import { mybukApi, type Organization } from '../services/mybukApi';

export const MYBUK_ROOT_FOLDER_NAME = 'MyBUK';

export const MYBUK_TOP_FOLDERS = [
  'Business Documents',
  'Financial Records',
  'Receipts',
  'Sales Invoices',
  'Purchase Invoices',
  'Bank Statements',
  'Payment Remittances',
  'Payroll Records',
  'Tax Records',
  'Financial Reports',
  'Supporting Documents',
] as const;

export const MYBUK_FINANCIAL_YEARS = ['2025', '2026', '2027'] as const;

export interface TrackedDriveFolder {
  path: string;
  folderId: string;
  url: string;
  createdAt: string;
}

// In-memory session cache of verified/created Google Drive folder IDs
const folderIdCache = new Map<string, string>();
const trackedFoldersMap = new Map<string, TrackedDriveFolder>();

export function getDriveFolderUrl(folderId: string): string {
  return `https://drive.google.com/drive/folders/${encodeURIComponent(folderId)}`;
}

export function getTrackedDriveFolders(): TrackedDriveFolder[] {
  return Array.from(trackedFoldersMap.values());
}

export function clearDriveFolderCache(): void {
  folderIdCache.clear();
  trackedFoldersMap.clear();
}

function recordTrackedFolder(path: string, folderId: string): void {
  if (!folderId) return;
  if (!trackedFoldersMap.has(path)) {
    trackedFoldersMap.set(path, {
      path,
      folderId,
      url: getDriveFolderUrl(folderId),
      createdAt: new Date().toISOString(),
    });
  }
}

async function driveJson(url: string, accessToken: string, init?: RequestInit) {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.headers || {}),
    },
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json?.error?.message || `Google Drive request failed (${res.status})`);
  }
  return json;
}

async function findExistingFolder(
  accessToken: string,
  candidateNames: string[],
  parentId?: string
): Promise<string | null> {
  const nameFilter =
    candidateNames.length === 1
      ? `name = '${candidateNames[0].replace(/'/g, "\\'")}'`
      : `(${candidateNames
          .map((n) => `name = '${n.replace(/'/g, "\\'")}'`)
          .join(' or ')})`;

  const qParts = [
    `mimeType = 'application/vnd.google-apps.folder'`,
    nameFilter,
    `trashed = false`,
  ];
  if (parentId) {
    qParts.push(`'${parentId}' in parents`);
  }
  const q = encodeURIComponent(qParts.join(' and '));
  const list = await driveJson(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&pageSize=5`,
    accessToken
  );
  if (Array.isArray(list.files) && list.files.length > 0) {
    return list.files[0].id as string;
  }
  return null;
}

async function findOrCreateFolder(
  accessToken: string,
  name: string,
  parentId?: string,
  aliasNames?: string[]
): Promise<{ id: string; created: boolean }> {
  const cacheKey = `${parentId || 'ROOT'}::${name}`;
  const cached = folderIdCache.get(cacheKey);
  if (cached) {
    return { id: cached, created: false };
  }

  const existingId = await findExistingFolder(
    accessToken,
    aliasNames && aliasNames.length > 0 ? aliasNames : [name],
    parentId
  );
  if (existingId) {
    folderIdCache.set(cacheKey, existingId);
    return { id: existingId, created: false };
  }

  const created = await driveJson(
    'https://www.googleapis.com/drive/v3/files?fields=id,name',
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name,
        mimeType: 'application/vnd.google-apps.folder',
        ...(parentId ? { parents: [parentId] } : {}),
      }),
    }
  );
  const newId = created.id as string;
  folderIdCache.set(cacheKey, newId);
  return { id: newId, created: true };
}

/**
 * Automatically ensures the client's root "MyBUK" folder exists in Google Drive.
 * Reuses an existing "MyBUK" (or legacy "MYBUK") folder if already present.
 */
export async function ensureMyBukRootFolder(
  accessToken: string,
  existingRootId?: string
): Promise<{
  rootFolderId: string;
  rootFolderUrl: string;
  created: boolean;
}> {
  let rootFolderId = existingRootId || '';
  let created = false;
  const cachedRootId = folderIdCache.get(`ROOT::${MYBUK_ROOT_FOLDER_NAME}`);

  if (rootFolderId && cachedRootId !== rootFolderId) {
    try {
      const check = await driveJson(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(rootFolderId)}?fields=id,trashed`,
        accessToken
      );
      if (check.trashed) {
        rootFolderId = '';
      }
    } catch {
      rootFolderId = '';
    }
  }

  if (!rootFolderId) {
    const res = await findOrCreateFolder(
      accessToken,
      MYBUK_ROOT_FOLDER_NAME,
      undefined,
      ['MyBUK', 'MYBUK']
    );
    rootFolderId = res.id;
    created = res.created;
  }

  folderIdCache.set(`ROOT::${MYBUK_ROOT_FOLDER_NAME}`, rootFolderId);
  recordTrackedFolder(MYBUK_ROOT_FOLDER_NAME, rootFolderId);

  return {
    rootFolderId,
    rootFolderUrl: getDriveFolderUrl(rootFolderId),
    created,
  };
}

/**
 * Progressively ensures only the folder path needed for a specific client interaction
 * inside the root "MyBUK" Google Drive folder (e.g. ['Sales Invoices', '2026']).
 */
export async function ensureInteractionFolder(params: {
  accessToken: string;
  rootFolderId?: string;
  folderPath: string[];
}): Promise<{
  rootFolderId: string;
  folderId: string;
  folderUrl: string;
  fullPath: string;
}> {
  const root = await ensureMyBukRootFolder(params.accessToken, params.rootFolderId);
  let currentParentId = root.rootFolderId;
  const segments = [MYBUK_ROOT_FOLDER_NAME];

  for (const rawSegment of params.folderPath) {
    const segment = rawSegment.trim();
    if (!segment) continue;
    const folder = await findOrCreateFolder(params.accessToken, segment, currentParentId);
    currentParentId = folder.id;
    segments.push(segment);
    recordTrackedFolder(segments.join(' / '), currentParentId);
  }

  return {
    rootFolderId: root.rootFolderId,
    folderId: currentParentId,
    folderUrl: getDriveFolderUrl(currentParentId),
    fullPath: segments.join(' / '),
  };
}

/**
 * Non-blocking helper invoked after client interactions (invoicing, receipts,
 * banking, payroll, taxation, reporting, onboarding) to progressively create
 * the corresponding folder inside MyBUK when Google Drive is authorized.
 */
export async function syncDriveFolderInteraction(params: {
  org?: Organization | null;
  folderPath: string[];
  existingRootId?: string;
  onRootSynced?: (rootFolderId: string, updatedOrg?: Organization) => void;
}): Promise<{
  rootFolderId: string;
  folderId: string;
  folderUrl: string;
  fullPath: string;
} | null> {
  const token = getWorkspaceAccessToken();
  if (!token) return null;

  try {
    const res = await ensureInteractionFolder({
      accessToken: token,
      rootFolderId: params.org?.driveRootFolderId || params.existingRootId || undefined,
      folderPath: params.folderPath,
    });

    if (params.org?.id && !params.org.driveRootFolderId && res.rootFolderId) {
      try {
        const upd = await mybukApi.updateOrgSettings(params.org.id, {
          driveRootFolderId: res.rootFolderId,
        });
        params.onRootSynced?.(res.rootFolderId, { ...params.org, ...upd.organization });
      } catch {
        params.onRootSynced?.(res.rootFolderId);
      }
    } else if (res.rootFolderId) {
      params.onRootSynced?.(res.rootFolderId);
    }

    return res;
  } catch {
    return null;
  }
}

export async function syncDriveIndustryStructure(params: {
  org: Organization;
  folderNames: readonly string[];
  existingRootId?: string;
  onRootSynced?: (rootFolderId: string, updatedOrg?: Organization) => void;
}): Promise<void> {
  const basePath = ['Business Documents', params.org.name];
  const base = await syncDriveFolderInteraction({
    org: params.org,
    folderPath: basePath,
    existingRootId: params.existingRootId,
    onRootSynced: params.onRootSynced,
  });
  if (!base) return;

  for (const folderName of params.folderNames) {
    await syncDriveFolderInteraction({
      org: { ...params.org, driveRootFolderId: base.rootFolderId },
      folderPath: [...basePath, folderName],
      existingRootId: base.rootFolderId,
      onRootSynced: params.onRootSynced,
    });
  }
}

export async function ensureMyBukDriveHierarchy(
  accessToken: string,
  existingRootId?: string
): Promise<{
  rootFolderId: string;
  folderMap: Record<string, string>;
}> {
  const root = await ensureMyBukRootFolder(accessToken, existingRootId);
  const rootFolderId = root.rootFolderId;

  const folderMap: Record<string, string> = {
    [MYBUK_ROOT_FOLDER_NAME]: rootFolderId,
    MYBUK: rootFolderId,
  };

  for (const name of MYBUK_TOP_FOLDERS) {
    const res = await findOrCreateFolder(accessToken, name, rootFolderId);
    folderMap[name] = res.id;
    recordTrackedFolder(`${MYBUK_ROOT_FOLDER_NAME} / ${name}`, res.id);
  }
  const financialRecordsId = folderMap['Financial Records'];
  for (const yr of MYBUK_FINANCIAL_YEARS) {
    const res = await findOrCreateFolder(accessToken, yr, financialRecordsId);
    folderMap[`Financial Records/${yr}`] = res.id;
    recordTrackedFolder(`${MYBUK_ROOT_FOLDER_NAME} / Financial Records / ${yr}`, res.id);
  }

  return { rootFolderId, folderMap };
}

export async function uploadFileToDrive(params: {
  accessToken: string;
  folderId: string;
  file: File;
}): Promise<{ id: string; name: string; webViewLink: string }> {
  const metadata = {
    name: params.file.name,
    parents: [params.folderId],
  };

  const form = new FormData();
  form.append(
    'metadata',
    new Blob([JSON.stringify(metadata)], { type: 'application/json' })
  );
  form.append('file', params.file);

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
      },
      body: form,
    }
  );

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json?.error?.message || `Google Drive upload failed (${res.status})`);
  }

  return {
    id: String(json.id || ''),
    name: String(json.name || params.file.name),
    webViewLink: String(
      json.webViewLink || `https://drive.google.com/file/d/${json.id}/view`
    ),
  };
}

export async function sendEmailViaGmail(params: {
  accessToken: string;
  toEmail: string;
  subject: string;
  bodyText: string;
}): Promise<{ id: string }> {
  const rawLines = [
    `To: ${params.toEmail}`,
    `Subject: ${params.subject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    params.bodyText,
  ].join('\r\n');

  const bytes = new TextEncoder().encode(rawLines);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const encoded = btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw: encoded }),
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json?.error?.message || `Gmail send failed (${res.status})`);
  }
  return { id: String(json.id || '') };
}
