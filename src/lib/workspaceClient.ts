import { getWorkspaceAccessToken } from './firebase';
import { buildIndustryPreparationBundle } from './industryTemplates';
import { mybukApi, type Organization } from '../services/mybukApi';

export const MYBUK_ROOT_FOLDER_NAME = 'MyBUK';
export const MYBUK_AI_FOLDER_NAME = 'MyBUK AI';

export const MYBUK_TOP_FOLDERS = [
  'MyBUK AI',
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

export interface DriveAiFileSnapshot {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  modifiedTime: string;
  webViewLink: string;
  textContent?: string;
  inlineBase64?: string;
  contentStatus: 'text_read' | 'binary_attached' | 'metadata_only';
}

export interface DriveWorkspaceFileRef {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime: string;
  webViewLink: string;
}

export interface DriveAiFolderReadResult {
  connected: boolean;
  folderId: string;
  folderUrl: string;
  folderNames: string[];
  files: DriveAiFileSnapshot[];
  workspaceFiles?: DriveWorkspaceFileRef[];
  fetchedAt: string;
  error?: string;
}

// In-memory session cache of verified/created Google Drive folder IDs
const folderIdCache = new Map<string, string>();
const trackedFoldersMap = new Map<string, TrackedDriveFolder>();
let cachedAiFolderSnapshot: { key: string; ts: number; data: DriveAiFolderReadResult } | null = null;

export function getDriveFolderUrl(folderId: string): string {
  return `https://drive.google.com/drive/folders/${encodeURIComponent(folderId)}`;
}

export function getTrackedDriveFolders(): TrackedDriveFolder[] {
  return Array.from(trackedFoldersMap.values());
}

export function clearDriveFolderCache(): void {
  folderIdCache.clear();
  trackedFoldersMap.clear();
  cachedAiFolderSnapshot = null;
}

export function invalidateAiDriveCache(): void {
  cachedAiFolderSnapshot = null;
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

async function driveFetchText(url: string, accessToken: string): Promise<string> {
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    throw new Error(`Google Drive text read failed (${res.status})`);
  }
  return res.text();
}

async function driveFetchArrayBuffer(url: string, accessToken: string): Promise<ArrayBuffer> {
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    throw new Error(`Google Drive binary read failed (${res.status})`);
  }
  return res.arrayBuffer();
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

async function findMatchingFolders(
  accessToken: string,
  candidateNames: string[],
  parentId?: string
): Promise<Array<{ id: string; name: string; parents?: string[] }>> {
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
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,parents)&pageSize=10&orderBy=modifiedTime desc`,
    accessToken
  );
  return Array.isArray(list.files) ? list.files : [];
}

async function findExistingFolder(
  accessToken: string,
  candidateNames: string[],
  parentId?: string
): Promise<string | null> {
  const files = await findMatchingFolders(accessToken, candidateNames, parentId);
  return files.length > 0 ? String(files[0].id) : null;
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
 * Finds an existing "MyBUK AI" folder anywhere in the user's Drive (inside My Drive root
 * or inside MyBUK) or creates "MyBUK / MyBUK AI" if none exists yet.
 */
export async function ensureMyBukAiFolder(
  accessToken: string,
  rootFolderId?: string,
  existingAiFolderId?: string
): Promise<{
  aiFolderId: string;
  aiFolderUrl: string;
  created: boolean;
}> {
  let aiFolderId = existingAiFolderId || '';
  let created = false;
  const cached = folderIdCache.get(`DRIVE_WIDE::${MYBUK_AI_FOLDER_NAME}`);

  if (aiFolderId && cached !== aiFolderId) {
    try {
      const check = await driveJson(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(aiFolderId)}?fields=id,trashed`,
        accessToken
      );
      if (check.trashed) {
        aiFolderId = '';
      }
    } catch {
      aiFolderId = '';
    }
  }

  if (!aiFolderId) {
    const matches = await findMatchingFolders(accessToken, ['MyBUK AI', 'MYBUK AI', 'MyBUK-AI']);
    if (matches.length > 0) {
      aiFolderId = matches[0].id;
    }
  }

  if (!aiFolderId) {
    const parent = rootFolderId || (await ensureMyBukRootFolder(accessToken)).rootFolderId;
    const res = await findOrCreateFolder(accessToken, MYBUK_AI_FOLDER_NAME, parent);
    aiFolderId = res.id;
    created = res.created;
  }

  folderIdCache.set(`DRIVE_WIDE::${MYBUK_AI_FOLDER_NAME}`, aiFolderId);
  recordTrackedFolder(MYBUK_AI_FOLDER_NAME, aiFolderId);

  return {
    aiFolderId,
    aiFolderUrl: getDriveFolderUrl(aiFolderId),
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
 * Automatically maps the client's Google Drive upon email login or business setup:
 * 1. Locates/creates "MyBUK" root folder
 * 2. Locates/creates "MyBUK AI" folder (which the AI Accountant reads)
 * 3. Organizes industry-specific subfolders inside MyBUK when business types are selected
 */
export async function autoMapClientDriveWorkspace(params: {
  accessToken: string;
  userEmail?: string;
  org?: Organization | null;
  existingRootId?: string;
  existingAiFolderId?: string;
}): Promise<{
  rootFolderId: string;
  rootFolderUrl: string;
  aiFolderId: string;
  aiFolderUrl: string;
  industryFolders: string[];
}> {
  const root = await ensureMyBukRootFolder(
    params.accessToken,
    params.org?.driveRootFolderId || params.existingRootId || undefined
  );
  const ai = await ensureMyBukAiFolder(
    params.accessToken,
    root.rootFolderId,
    params.org?.driveAiFolderId || params.existingAiFolderId || undefined
  );

  const industryFolders: string[] = [];
  if (params.org?.name) {
    const bizDoc = await findOrCreateFolder(params.accessToken, 'Business Documents', root.rootFolderId);
    recordTrackedFolder(`${MYBUK_ROOT_FOLDER_NAME} / Business Documents`, bizDoc.id);
    const orgFolder = await findOrCreateFolder(params.accessToken, params.org.name, bizDoc.id);
    recordTrackedFolder(`${MYBUK_ROOT_FOLDER_NAME} / Business Documents / ${params.org.name}`, orgFolder.id);
  }

  if (params.org?.businessTypes && params.org.businessTypes.length > 0) {
    const bundle = buildIndustryPreparationBundle(params.org.businessTypes);
    if (bundle.driveSubfolders.length > 0) {
      const indParent = await findOrCreateFolder(params.accessToken, 'Industry Operations', root.rootFolderId);
      recordTrackedFolder(`${MYBUK_ROOT_FOLDER_NAME} / Industry Operations`, indParent.id);

      for (const sub of bundle.driveSubfolders) {
        const subFolder = await findOrCreateFolder(params.accessToken, sub, indParent.id);
        recordTrackedFolder(`${MYBUK_ROOT_FOLDER_NAME} / Industry Operations / ${sub}`, subFolder.id);
        industryFolders.push(sub);
      }
    }

    // Ensure an industry setup guide exists inside MyBUK AI if not already created
    try {
      const guideName = `MyBUK_Industry_Guide_${params.org.id}.txt`;
      const q = encodeURIComponent(
        `name = '${guideName.replace(/'/g, "\\'")}' and '${ai.aiFolderId}' in parents and trashed = false`
      );
      const existingGuide = await driveJson(
        `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id)&pageSize=1`,
        params.accessToken
      );
      if (!Array.isArray(existingGuide.files) || existingGuide.files.length === 0) {
        const guideBody = [
          `MyBUK AI Workspace Guide — ${params.org.name}`,
          `Industry Profile: ${bundle.industrySummary}`,
          `Currency: ${params.org.currency} | Basis: ${params.org.accountingBasis.toUpperCase()}`,
          '',
          'How Jasper (MyBUK AI) uses this folder:',
          'Place any Google Docs, Google Sheets, CSV exports, PDF statements, or receipt images inside this "MyBUK AI" folder.',
          'Jasper automatically reads files here together with your Cloud Firestore records to prepare reports, answer questions, and assist with business administration.',
          '',
          'Prepared Industry Subfolders in MyBUK / Industry Operations:',
          ...bundle.driveSubfolders.map((f) => `- ${f}`),
          '',
          'Tax & Compliance Notes:',
          ...bundle.taxNotes.map((n) => `- ${n}`),
        ].join('\n');

        const blob = new Blob([guideBody], { type: 'text/plain' });
        const file = new File([blob], guideName, { type: 'text/plain' });
        await uploadFileToDrive({
          accessToken: params.accessToken,
          folderId: ai.aiFolderId,
          file,
        });
      }
    } catch {
      // Non-blocking guide creation
    }
  }

  return {
    rootFolderId: root.rootFolderId,
    rootFolderUrl: root.rootFolderUrl,
    aiFolderId: ai.aiFolderId,
    aiFolderUrl: ai.aiFolderUrl,
    industryFolders,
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

export async function ensureMyBukDriveHierarchy(
  accessToken: string,
  existingRootId?: string,
  businessTypes?: string[]
): Promise<{
  rootFolderId: string;
  aiFolderId: string;
  folderMap: Record<string, string>;
}> {
  const root = await ensureMyBukRootFolder(accessToken, existingRootId);
  const rootFolderId = root.rootFolderId;

  const folderMap: Record<string, string> = {
    [MYBUK_ROOT_FOLDER_NAME]: rootFolderId,
    MYBUK: rootFolderId,
  };

  for (const name of MYBUK_TOP_FOLDERS) {
    if (name === MYBUK_AI_FOLDER_NAME) {
      const aiRes = await ensureMyBukAiFolder(accessToken, rootFolderId);
      folderMap[name] = aiRes.aiFolderId;
      recordTrackedFolder(`${MYBUK_ROOT_FOLDER_NAME} / ${name}`, aiRes.aiFolderId);
      continue;
    }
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

  if (businessTypes && businessTypes.length > 0) {
    const bundle = buildIndustryPreparationBundle(businessTypes);
    if (bundle.driveSubfolders.length > 0) {
      const indParent = await findOrCreateFolder(accessToken, 'Industry Operations', rootFolderId);
      folderMap['Industry Operations'] = indParent.id;
      recordTrackedFolder(`${MYBUK_ROOT_FOLDER_NAME} / Industry Operations`, indParent.id);
      for (const sub of bundle.driveSubfolders) {
        const subRes = await findOrCreateFolder(accessToken, sub, indParent.id);
        folderMap[`Industry Operations/${sub}`] = subRes.id;
        recordTrackedFolder(`${MYBUK_ROOT_FOLDER_NAME} / Industry Operations / ${sub}`, subRes.id);
      }
    }
  }

  return {
    rootFolderId,
    aiFolderId: folderMap[MYBUK_AI_FOLDER_NAME] || '',
    folderMap,
  };
}

/**
 * Reads files from ALL Google Drive folders named "MyBUK AI" (plus any mapped aiFolderId),
 * exporting Google Docs/Sheets/Slides and downloading text/CSV/PDF/image contents so the
 * AI Accountant can analyze them alongside Cloud Firestore data.
 */
export async function readMyBukAiDriveFolder(params: {
  accessToken: string;
  aiFolderId?: string;
  rootFolderId?: string;
  forceRefresh?: boolean;
}): Promise<DriveAiFolderReadResult> {
  const cacheKey = `${params.aiFolderId || ''}:${params.rootFolderId || ''}`;
  if (
    !params.forceRefresh &&
    cachedAiFolderSnapshot &&
    cachedAiFolderSnapshot.key === cacheKey &&
    Date.now() - cachedAiFolderSnapshot.ts < 30000
  ) {
    return cachedAiFolderSnapshot.data;
  }

  try {
    const matchedFolders = await findMatchingFolders(params.accessToken, [
      'MyBUK AI',
      'MYBUK AI',
      'MyBUK-AI',
    ]);
    const folderIds = new Set<string>(matchedFolders.map((f) => f.id));
    if (params.aiFolderId) {
      folderIds.add(params.aiFolderId);
    }

    if (folderIds.size === 0) {
      const ensured = await ensureMyBukAiFolder(params.accessToken, params.rootFolderId);
      folderIds.add(ensured.aiFolderId);
    }

    const folderIdList = Array.from(folderIds);
    const primaryFolderId = params.aiFolderId || folderIdList[0] || '';
    const parentQuery = folderIdList.map((id) => `'${id}' in parents`).join(' or ');
    const listQ = encodeURIComponent(`(${parentQuery}) and trashed = false`);
    const listed = await driveJson(
      `https://www.googleapis.com/drive/v3/files?q=${listQ}&fields=files(id,name,mimeType,size,modifiedTime,webViewLink)&orderBy=modifiedTime desc&pageSize=25`,
      params.accessToken
    );

    const rawEntries: any[] = Array.isArray(listed.files) ? listed.files : [];
    const subfolders = rawEntries
      .filter((f) => f.mimeType === 'application/vnd.google-apps.folder')
      .slice(0, 4);
    let candidateFiles = rawEntries.filter(
      (f) => f.mimeType !== 'application/vnd.google-apps.folder'
    );

    if (subfolders.length > 0 && candidateFiles.length < 20) {
      const subParentQuery = subfolders.map((f) => `'${f.id}' in parents`).join(' or ');
      const subQ = encodeURIComponent(
        `(${subParentQuery}) and mimeType != 'application/vnd.google-apps.folder' and trashed = false`
      );
      const subList = await driveJson(
        `https://www.googleapis.com/drive/v3/files?q=${subQ}&fields=files(id,name,mimeType,size,modifiedTime,webViewLink)&orderBy=modifiedTime desc&pageSize=15`,
        params.accessToken
      );
      if (Array.isArray(subList.files)) {
        candidateFiles = [...candidateFiles, ...subList.files];
      }
    }

    // Deduplicate by file id & keep up to 15 most recently modified files
    const seenIds = new Set<string>();
    const uniqueFiles = candidateFiles
      .filter((f) => {
        if (!f?.id || seenIds.has(f.id)) return false;
        seenIds.add(f.id);
        return true;
      })
      .slice(0, 15);

    let binaryCount = 0;
    const snapshots: DriveAiFileSnapshot[] = await Promise.all(
      uniqueFiles.map(async (f): Promise<DriveAiFileSnapshot> => {
        const id = String(f.id);
        const name = String(f.name || 'Untitled');
        const mimeType = String(f.mimeType || 'application/octet-stream');
        const sizeBytes = Number(f.size) || 0;
        const modifiedTime = String(f.modifiedTime || '');
        const webViewLink = String(
          f.webViewLink || `https://drive.google.com/file/d/${encodeURIComponent(id)}/view`
        );

        try {
          if (mimeType === 'application/vnd.google-apps.document') {
            const text = await driveFetchText(
              `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}/export?mimeType=text/plain`,
              params.accessToken
            );
            return {
              id,
              name,
              mimeType,
              sizeBytes,
              modifiedTime,
              webViewLink,
              textContent: text.slice(0, 12000),
              contentStatus: 'text_read',
            };
          }

          if (mimeType === 'application/vnd.google-apps.spreadsheet') {
            const csv = await driveFetchText(
              `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}/export?mimeType=text/csv`,
              params.accessToken
            );
            return {
              id,
              name,
              mimeType,
              sizeBytes,
              modifiedTime,
              webViewLink,
              textContent: csv.slice(0, 12000),
              contentStatus: 'text_read',
            };
          }

          if (mimeType === 'application/vnd.google-apps.presentation') {
            const text = await driveFetchText(
              `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}/export?mimeType=text/plain`,
              params.accessToken
            );
            return {
              id,
              name,
              mimeType,
              sizeBytes,
              modifiedTime,
              webViewLink,
              textContent: text.slice(0, 8000),
              contentStatus: 'text_read',
            };
          }

          const lowerName = name.toLowerCase();
          const isPlainText =
            mimeType.startsWith('text/') ||
            mimeType === 'application/json' ||
            mimeType === 'application/csv' ||
            lowerName.endsWith('.csv') ||
            lowerName.endsWith('.txt') ||
            lowerName.endsWith('.md') ||
            lowerName.endsWith('.json');

          if (isPlainText && sizeBytes <= 2_000_000) {
            const text = await driveFetchText(
              `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media`,
              params.accessToken
            );
            return {
              id,
              name,
              mimeType,
              sizeBytes,
              modifiedTime,
              webViewLink,
              textContent: text.slice(0, 12000),
              contentStatus: 'text_read',
            };
          }

          const isAttachableBinary =
            mimeType === 'application/pdf' || mimeType.startsWith('image/');
          if (isAttachableBinary && sizeBytes <= 3_500_000 && binaryCount < 3) {
            binaryCount++;
            const buf = await driveFetchArrayBuffer(
              `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media`,
              params.accessToken
            );
            return {
              id,
              name,
              mimeType,
              sizeBytes,
              modifiedTime,
              webViewLink,
              inlineBase64: arrayBufferToBase64(buf),
              contentStatus: 'binary_attached',
            };
          }
        } catch {
          // Fall back to metadata-only if an individual file fails to read
        }

        return {
          id,
          name,
          mimeType,
          sizeBytes,
          modifiedTime,
          webViewLink,
          contentStatus: 'metadata_only',
        };
      })
    );

    let workspaceFiles: DriveWorkspaceFileRef[] = [];
    if (params.rootFolderId) {
      try {
        const rootFoldersRes = await driveJson(
          `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
            `'${params.rootFolderId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
          )}&fields=files(id,name)&pageSize=20`,
          params.accessToken
        );
        const searchFolderIds = [
          params.rootFolderId,
          ...(Array.isArray(rootFoldersRes.files)
            ? rootFoldersRes.files.map((rf: any) => String(rf.id))
            : []),
        ].slice(0, 12);
        const wsQuery = encodeURIComponent(
          `(${searchFolderIds.map((id) => `'${id}' in parents`).join(' or ')}) and mimeType != 'application/vnd.google-apps.folder' and trashed = false`
        );
        const wsList = await driveJson(
          `https://www.googleapis.com/drive/v3/files?q=${wsQuery}&fields=files(id,name,mimeType,modifiedTime,webViewLink)&orderBy=modifiedTime desc&pageSize=20`,
          params.accessToken
        );
        if (Array.isArray(wsList.files)) {
          workspaceFiles = wsList.files.map((wf: any) => ({
            id: String(wf.id),
            name: String(wf.name || 'Untitled'),
            mimeType: String(wf.mimeType || 'application/octet-stream'),
            modifiedTime: String(wf.modifiedTime || ''),
            webViewLink: String(
              wf.webViewLink || `https://drive.google.com/file/d/${encodeURIComponent(String(wf.id))}/view`
            ),
          }));
        }
      } catch {
        // Non-blocking workspace index
      }
    }

    const result: DriveAiFolderReadResult = {
      connected: true,
      folderId: primaryFolderId,
      folderUrl: primaryFolderId ? getDriveFolderUrl(primaryFolderId) : '',
      folderNames: matchedFolders.map((f) => f.name),
      files: snapshots,
      workspaceFiles,
      fetchedAt: new Date().toISOString(),
    };
    cachedAiFolderSnapshot = { key: cacheKey, ts: Date.now(), data: result };
    return result;
  } catch (err: any) {
    return {
      connected: false,
      folderId: params.aiFolderId || '',
      folderUrl: params.aiFolderId ? getDriveFolderUrl(params.aiFolderId) : '',
      folderNames: [],
      files: [],
      fetchedAt: new Date().toISOString(),
      error: err?.message || 'Unable to read MyBUK AI folder from Google Drive.',
    };
  }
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
