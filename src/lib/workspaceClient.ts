import {
  getWorkspaceAccessToken,
  getWorkspaceProvider,
  type WorkspaceProvider,
} from './firebase';
import { getIndustryProfiles, type IndustryId } from './industryProfiles';
import { classifyEmailForReply } from './inboxFilter';
import { mybukApi, type Organization } from '../services/mybukApi';

export const MYBUK_ROOT_FOLDER_NAME = 'MyBUK';
export const MYBUK_AI_FOLDER_NAME = 'MyBUK AI';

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
  MYBUK_AI_FOLDER_NAME,
] as const;

export const MYBUK_FINANCIAL_YEARS = ['2025', '2026', '2027'] as const;

export interface TrackedDriveFolder {
  path: string;
  folderId: string;
  url: string;
  createdAt: string;
}

export async function syncMyBukGoogleTasks(params: {
  accessToken: string;
  reminders: Array<{ id: string; title: string; notes: string; dueDate: string }>;
}): Promise<{ syncedCount: number }> {
  if (getWorkspaceProvider() !== 'google') {
    throw new Error('Google Tasks synchronization requires Google Workspace sign-in.');
  }

  const headers = {
    Authorization: `Bearer ${params.accessToken}`,
    'Content-Type': 'application/json',
  };
  const listResponse = await fetch(
    'https://tasks.googleapis.com/tasks/v1/users/@me/lists',
    { headers }
  );
  if (!listResponse.ok) {
    if (listResponse.status === 401 || listResponse.status === 403) {
      let detail = '';
      try {
        const errorBody = await listResponse.json() as { error?: { message?: string } };
        detail = errorBody?.error?.message ? ` ${errorBody.error.message}` : '';
      } catch {}
      throw new Error(`Google Tasks permission was denied or is missing. Reconnect Google and grant Tasks access.${detail}`);
    }
    throw new Error(`Could not access Google Tasks (HTTP ${listResponse.status}).`);
  }
  const lists = await listResponse.json() as { items?: Array<{ id: string; title: string }> };
  let mybukList = (lists.items || []).find((item) => item.title === 'MyBUK Reminders');
  if (!mybukList) {
    const createListResponse = await fetch(
      'https://tasks.googleapis.com/tasks/v1/users/@me/lists',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ title: 'MyBUK Reminders' }),
      }
    );
    if (!createListResponse.ok) {
      throw new Error('Could not create the MyBUK Reminders task list.');
    }
    mybukList = await createListResponse.json() as { id: string; title: string };
  }

  const taskResponse = await fetch(
    `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(mybukList.id)}/tasks?showCompleted=true&showHidden=true`,
    { headers }
  );
  if (!taskResponse.ok) throw new Error('Could not read MyBUK Google Tasks.');
  const existing = await taskResponse.json() as {
    items?: Array<{ title?: string; notes?: string; due?: string; status?: string }>;
  };
  const existingKeys = new Set(
    (existing.items || []).map((task) =>
      `${String(task.title || '')}|${String(task.notes || '')}|${String(task.due || '').slice(0, 10)}`
    )
  );

  let syncedCount = 0;
  for (const reminder of params.reminders) {
    const due = `${reminder.dueDate.slice(0, 10)}T00:00:00.000Z`;
    const notes = `${reminder.notes}\nMyBUK reminder ID: ${reminder.id}`;
    const key = `${reminder.title}|${notes}|${due.slice(0, 10)}`;
    if (existingKeys.has(key)) continue;
    const createResponse = await fetch(
      `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(mybukList.id)}/tasks`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          title: reminder.title,
          notes,
          due,
          status: 'needsAction',
        }),
      }
    );
    if (createResponse.ok) syncedCount += 1;
  }
  return { syncedCount };
}

export interface DriveAiFileContext {
  id: string;
  name: string;
  mimeType: string;
  webViewLink: string;
  modifiedTime: string;
  textExcerpt?: string;
  inlineBase64?: string;
}

export interface DriveAiFolderReadResult {
  aiFolderId: string;
  aiFolderUrl: string;
  files: DriveAiFileContext[];
}

export interface DriveEntryItem {
  id: string;
  name: string;
  mimeType: string;
  isFolder: boolean;
  sizeBytes: number;
  modifiedTime: string;
  webViewLink: string;
  parentId?: string;
}

export interface DriveTreeNode {
  id: string;
  name: string;
  path: string;
  webViewLink: string;
  isAiFolder: boolean;
  fileCount: number;
  subfolders: DriveTreeNode[];
  files: DriveEntryItem[];
}

const FOLDER_MIME = 'application/vnd.google-apps.folder';
const GRAPH_BASE = 'https://graph.microsoft.com/v1.0';

export interface MappedDriveTreeResult {
  rootFolderId: string;
  aiFolderId: string;
  tree: DriveTreeNode;
  nodesById: Record<string, DriveTreeNode>;
  totalFolders: number;
  totalFiles: number;
}

export interface AutoMapDriveResult {
  rootFolderId: string;
  aiFolderId: string;
  mailboxEmail?: string;
  updatedOrg?: Organization;
  mappedTree?: MappedDriveTreeResult;
}

// In-memory session cache of verified/created Drive/OneDrive folder IDs and web URLs
const folderIdCache = new Map<string, string>();
const folderWebUrlCache = new Map<string, string>();
const trackedFoldersMap = new Map<string, TrackedDriveFolder>();
const cachedMappedDriveTrees = new Map<string, MappedDriveTreeResult>();
const inFlightAutoMap = new Map<string, Promise<AutoMapDriveResult>>();
const completedAutoMapResults = new Map<string, AutoMapDriveResult>();

function resolveProvider(explicit?: WorkspaceProvider): WorkspaceProvider {
  return explicit || getWorkspaceProvider();
}

export function getDriveFolderUrl(folderId: string, provider?: WorkspaceProvider): string {
  const activeProvider = resolveProvider(provider);
  const cachedUrl = folderWebUrlCache.get(`${activeProvider}::${folderId}`);
  if (cachedUrl) return cachedUrl;
  if (activeProvider === 'microsoft') {
    return `https://onedrive.live.com/?id=${encodeURIComponent(folderId)}`;
  }
  return `https://drive.google.com/drive/folders/${encodeURIComponent(folderId)}`;
}

export function getTrackedDriveFolders(): TrackedDriveFolder[] {
  return Array.from(trackedFoldersMap.values());
}

export function getCachedMappedDriveTree(
  rootFolderId?: string,
  provider?: WorkspaceProvider
): MappedDriveTreeResult | null {
  if (!rootFolderId) return null;
  const activeProvider = resolveProvider(provider);
  return cachedMappedDriveTrees.get(`${activeProvider}::${rootFolderId}`) || null;
}

export function clearDriveFolderCache(): void {
  folderIdCache.clear();
  folderWebUrlCache.clear();
  trackedFoldersMap.clear();
  cachedMappedDriveTrees.clear();
  inFlightAutoMap.clear();
  completedAutoMapResults.clear();
}

function recordTrackedFolder(
  path: string,
  folderId: string,
  provider: WorkspaceProvider,
  explicitUrl?: string
): void {
  if (!folderId) return;
  if (explicitUrl) {
    folderWebUrlCache.set(`${provider}::${folderId}`, explicitUrl);
  }
  const url = explicitUrl || getDriveFolderUrl(folderId, provider);
  if (!trackedFoldersMap.has(path)) {
    trackedFoldersMap.set(path, {
      path,
      folderId,
      url,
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

async function graphJson(url: string, accessToken: string, init?: RequestInit) {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.headers || {}),
    },
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json?.error?.message || `OneDrive request failed (${res.status})`);
  }
  return json;
}

async function findExistingGoogleFolder(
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

  const qParts = [`mimeType = '${FOLDER_MIME}'`, nameFilter, `trashed = false`];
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

async function findExistingMicrosoftFolder(
  accessToken: string,
  candidateNames: string[],
  parentId?: string
): Promise<{ id: string; webUrl: string } | null> {
  const endpoint = parentId
    ? `${GRAPH_BASE}/me/drive/items/${encodeURIComponent(parentId)}/children?$top=200&$select=id,name,folder,webUrl`
    : `${GRAPH_BASE}/me/drive/root/children?$top=200&$select=id,name,folder,webUrl`;
  const list = await graphJson(endpoint, accessToken);
  const items: any[] = Array.isArray(list.value) ? list.value : [];
  for (const candidate of candidateNames) {
    const target = candidate.toLowerCase();
    const match = items.find(
      (item) => item.folder && String(item.name || '').toLowerCase() === target
    );
    if (match?.id) {
      const id = String(match.id);
      const webUrl = String(match.webUrl || getDriveFolderUrl(id, 'microsoft'));
      folderWebUrlCache.set(`microsoft::${id}`, webUrl);
      return { id, webUrl };
    }
  }
  return null;
}

async function findOrCreateFolder(
  accessToken: string,
  name: string,
  parentId?: string,
  aliasNames?: string[],
  provider: WorkspaceProvider = getWorkspaceProvider()
): Promise<{ id: string; created: boolean; webUrl: string }> {
  const cacheKey = `${provider}::${parentId || 'ROOT'}::${name}`;
  const cached = folderIdCache.get(cacheKey);
  if (cached) {
    return { id: cached, created: false, webUrl: getDriveFolderUrl(cached, provider) };
  }

  const names = aliasNames && aliasNames.length > 0 ? aliasNames : [name];

  if (provider === 'microsoft') {
    const existing = await findExistingMicrosoftFolder(accessToken, names, parentId);
    if (existing) {
      folderIdCache.set(cacheKey, existing.id);
      return { id: existing.id, created: false, webUrl: existing.webUrl };
    }

    const createUrl = parentId
      ? `${GRAPH_BASE}/me/drive/items/${encodeURIComponent(parentId)}/children`
      : `${GRAPH_BASE}/me/drive/root/children`;
    try {
      const created = await graphJson(createUrl, accessToken, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          folder: {},
          '@microsoft.graph.conflictBehavior': 'fail',
        }),
      });
      const newId = String(created.id || '');
      const webUrl = String(created.webUrl || getDriveFolderUrl(newId, 'microsoft'));
      folderIdCache.set(cacheKey, newId);
      folderWebUrlCache.set(`microsoft::${newId}`, webUrl);
      return { id: newId, created: true, webUrl };
    } catch (createErr) {
      const pathLookupUrl = parentId
        ? `${GRAPH_BASE}/me/drive/items/${encodeURIComponent(parentId)}:/${encodeURIComponent(name)}?$select=id,webUrl,folder`
        : `${GRAPH_BASE}/me/drive/root:/${encodeURIComponent(name)}?$select=id,webUrl,folder`;
      const byPath = await graphJson(pathLookupUrl, accessToken).catch(() => null);
      if (byPath?.id) {
        const id = String(byPath.id);
        const webUrl = String(byPath.webUrl || getDriveFolderUrl(id, 'microsoft'));
        folderIdCache.set(cacheKey, id);
        folderWebUrlCache.set(`microsoft::${id}`, webUrl);
        return { id, created: false, webUrl };
      }
      const fallback = await findExistingMicrosoftFolder(accessToken, names, parentId).catch(() => null);
      if (fallback) {
        folderIdCache.set(cacheKey, fallback.id);
        return { id: fallback.id, created: false, webUrl: fallback.webUrl };
      }
      throw createErr;
    }
  }

  const existingId = await findExistingGoogleFolder(accessToken, names, parentId);
  if (existingId) {
    folderIdCache.set(cacheKey, existingId);
    return { id: existingId, created: false, webUrl: getDriveFolderUrl(existingId, 'google') };
  }

  const created = await driveJson(
    'https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink',
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name,
        mimeType: FOLDER_MIME,
        ...(parentId ? { parents: [parentId] } : {}),
      }),
    }
  );
  const newId = String(created.id || '');
  const webUrl = String(created.webViewLink || getDriveFolderUrl(newId, 'google'));
  folderIdCache.set(cacheKey, newId);
  folderWebUrlCache.set(`google::${newId}`, webUrl);
  return { id: newId, created: true, webUrl };
}

/**
 * Automatically ensures the client's root "MyBUK" folder exists in Google Drive or OneDrive.
 * Reuses an existing "MyBUK" (or legacy "MYBUK") folder if already present.
 */
export async function ensureMyBukRootFolder(
  accessToken: string,
  existingRootId?: string,
  provider?: WorkspaceProvider
): Promise<{
  rootFolderId: string;
  rootFolderUrl: string;
  created: boolean;
}> {
  const activeProvider = resolveProvider(provider);
  let rootFolderId = existingRootId || '';
  let rootFolderUrl = '';
  let created = false;
  const cachedRootId = folderIdCache.get(`${activeProvider}::ROOT::${MYBUK_ROOT_FOLDER_NAME}`);

  if (rootFolderId && cachedRootId !== rootFolderId) {
    try {
      if (activeProvider === 'microsoft') {
        const check = await graphJson(
          `${GRAPH_BASE}/me/drive/items/${encodeURIComponent(rootFolderId)}?$select=id,webUrl,deleted`,
          accessToken
        );
        if (check.deleted) {
          rootFolderId = '';
        } else if (check.webUrl) {
          rootFolderUrl = String(check.webUrl);
        }
      } else {
        const check = await driveJson(
          `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(rootFolderId)}?fields=id,trashed,webViewLink`,
          accessToken
        );
        if (check.trashed) {
          rootFolderId = '';
        } else if (check.webViewLink) {
          rootFolderUrl = String(check.webViewLink);
        }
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
      ['MyBUK', 'MYBUK'],
      activeProvider
    );
    rootFolderId = res.id;
    rootFolderUrl = res.webUrl;
    created = res.created;
  }

  if (!rootFolderUrl) {
    rootFolderUrl = getDriveFolderUrl(rootFolderId, activeProvider);
  }
  folderIdCache.set(`${activeProvider}::ROOT::${MYBUK_ROOT_FOLDER_NAME}`, rootFolderId);
  recordTrackedFolder(MYBUK_ROOT_FOLDER_NAME, rootFolderId, activeProvider, rootFolderUrl);

  return {
    rootFolderId,
    rootFolderUrl,
    created,
  };
}

/**
 * Progressively ensures only the folder path needed for a specific client interaction
 * inside the root "MyBUK" cloud folder (e.g. ['Sales Invoices', '2026']).
 */
export async function ensureInteractionFolder(params: {
  accessToken: string;
  rootFolderId?: string;
  folderPath: string[];
  provider?: WorkspaceProvider;
}): Promise<{
  rootFolderId: string;
  folderId: string;
  folderUrl: string;
  fullPath: string;
}> {
  const activeProvider = resolveProvider(params.provider);
  const root = await ensureMyBukRootFolder(
    params.accessToken,
    params.rootFolderId,
    activeProvider
  );
  let currentParentId = root.rootFolderId;
  let currentUrl = root.rootFolderUrl;
  const segments = [MYBUK_ROOT_FOLDER_NAME];

  for (const rawSegment of params.folderPath) {
    const segment = rawSegment.trim();
    if (!segment) continue;
    const folder = await findOrCreateFolder(
      params.accessToken,
      segment,
      currentParentId,
      undefined,
      activeProvider
    );
    currentParentId = folder.id;
    currentUrl = folder.webUrl;
    segments.push(segment);
    recordTrackedFolder(segments.join(' / '), currentParentId, activeProvider, currentUrl);
  }

  return {
    rootFolderId: root.rootFolderId,
    folderId: currentParentId,
    folderUrl: currentUrl || getDriveFolderUrl(currentParentId, activeProvider),
    fullPath: segments.join(' / '),
  };
}

/**
 * Non-blocking helper invoked after client interactions to progressively create
 * the corresponding folder inside MyBUK when Google Drive or OneDrive is authorized.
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
      provider: getWorkspaceProvider(),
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

export async function ensureMyBukAiFolder(
  accessToken: string,
  existingAiFolderId?: string,
  existingRootId?: string,
  provider?: WorkspaceProvider
): Promise<{
  aiFolderId: string;
  aiFolderUrl: string;
  rootFolderId: string;
}> {
  const activeProvider = resolveProvider(provider);
  let aiFolderId = existingAiFolderId || '';
  let aiFolderUrl = '';
  const root = await ensureMyBukRootFolder(accessToken, existingRootId, activeProvider);

  if (aiFolderId) {
    try {
      if (activeProvider === 'microsoft') {
        const check = await graphJson(
          `${GRAPH_BASE}/me/drive/items/${encodeURIComponent(aiFolderId)}?$select=id,webUrl,deleted`,
          accessToken
        );
        if (check.deleted) aiFolderId = '';
        else if (check.webUrl) aiFolderUrl = String(check.webUrl);
      } else {
        const check = await driveJson(
          `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(aiFolderId)}?fields=id,trashed,webViewLink`,
          accessToken
        );
        if (check.trashed) aiFolderId = '';
        else if (check.webViewLink) aiFolderUrl = String(check.webViewLink);
      }
    } catch {
      aiFolderId = '';
    }
  }

  if (!aiFolderId) {
    const insideRoot =
      activeProvider === 'microsoft'
        ? await findExistingMicrosoftFolder(
            accessToken,
            [MYBUK_AI_FOLDER_NAME, 'MYBUK AI', 'MyBUK_AI'],
            root.rootFolderId
          )
        : await findExistingGoogleFolder(
            accessToken,
            [MYBUK_AI_FOLDER_NAME, 'MYBUK AI', 'MyBUK_AI'],
            root.rootFolderId
          );

    if (insideRoot) {
      if (typeof insideRoot === 'string') {
        aiFolderId = insideRoot;
      } else {
        aiFolderId = insideRoot.id;
        aiFolderUrl = insideRoot.webUrl;
      }
    } else {
      const topLevel =
        activeProvider === 'microsoft'
          ? await findExistingMicrosoftFolder(accessToken, [
              MYBUK_AI_FOLDER_NAME,
              'MYBUK AI',
              'MyBUK_AI',
            ])
          : await findExistingGoogleFolder(accessToken, [
              MYBUK_AI_FOLDER_NAME,
              'MYBUK AI',
              'MyBUK_AI',
            ]);
      if (topLevel) {
        if (typeof topLevel === 'string') {
          aiFolderId = topLevel;
        } else {
          aiFolderId = topLevel.id;
          aiFolderUrl = topLevel.webUrl;
        }
      } else {
        const created = await findOrCreateFolder(
          accessToken,
          MYBUK_AI_FOLDER_NAME,
          root.rootFolderId,
          undefined,
          activeProvider
        );
        aiFolderId = created.id;
        aiFolderUrl = created.webUrl;
      }
    }
  }

  if (!aiFolderUrl) {
    aiFolderUrl = getDriveFolderUrl(aiFolderId, activeProvider);
  }
  folderIdCache.set(`${activeProvider}::${root.rootFolderId}::${MYBUK_AI_FOLDER_NAME}`, aiFolderId);
  recordTrackedFolder(
    `${MYBUK_ROOT_FOLDER_NAME} / ${MYBUK_AI_FOLDER_NAME}`,
    aiFolderId,
    activeProvider,
    aiFolderUrl
  );

  return {
    aiFolderId,
    aiFolderUrl,
    rootFolderId: root.rootFolderId,
  };
}

export async function autoMapClientDriveWorkspace(params: {
  accessToken: string;
  org?: Organization | null;
  userEmail?: string;
  existingRootId?: string;
  existingAiFolderId?: string;
  provider?: WorkspaceProvider;
}): Promise<AutoMapDriveResult> {
  const activeProvider = resolveProvider(params.provider);
  const industriesKey = Array.isArray(params.org?.industries)
    ? params.org.industries.join(',')
    : String(params.org?.industry || '');
  const lockKey = `${activeProvider}::${params.org?.id || 'no-org'}::${industriesKey}::${params.accessToken.slice(-12)}`;
  const completed = completedAutoMapResults.get(lockKey);
  if (completed) {
    return completed;
  }
  const existingTask = inFlightAutoMap.get(lockKey);
  if (existingTask) {
    return existingTask;
  }

  const task = (async (): Promise<AutoMapDriveResult> => {
    const [hierarchy, mailbox] = await Promise.all([
      ensureMyBukDriveHierarchy(
        params.accessToken,
        params.org?.driveRootFolderId || params.existingRootId || undefined,
        params.org?.industries,
        params.org?.industry,
        activeProvider
      ),
      verifyMailboxConnection({
        accessToken: params.accessToken,
        provider: activeProvider,
      }).catch(() => null),
    ]);

    const mappedTree = await mapMyBukDriveTree({
      accessToken: params.accessToken,
      existingRootId: hierarchy.rootFolderId,
      existingAiFolderId: hierarchy.aiFolderId,
      maxDepth: 2,
      provider: activeProvider,
    }).catch(() => undefined);

    if (mappedTree) {
      cachedMappedDriveTrees.set(`${activeProvider}::${hierarchy.rootFolderId}`, mappedTree);
    }

    let updatedOrg: Organization | undefined;
    const email = (params.userEmail || mailbox?.emailAddress || '').trim().toLowerCase();
    if (
      params.org?.id &&
      (params.org.driveRootFolderId !== hierarchy.rootFolderId ||
        params.org.driveAiFolderId !== hierarchy.aiFolderId ||
        (email && params.org.driveConnectedEmail !== email))
    ) {
      try {
        const upd = await mybukApi.updateOrgSettings(params.org.id, {
          driveRootFolderId: hierarchy.rootFolderId,
          driveAiFolderId: hierarchy.aiFolderId,
          ...(email ? { driveConnectedEmail: email } : {}),
        });
        updatedOrg = { ...params.org, ...upd.organization };
      } catch {
        // Non-blocking: local Drive mapping still active for this session
      }
    }

    const result: AutoMapDriveResult = {
      rootFolderId: hierarchy.rootFolderId,
      aiFolderId: hierarchy.aiFolderId,
      ...(email ? { mailboxEmail: email } : {}),
      updatedOrg,
      ...(mappedTree ? { mappedTree } : {}),
    };
    completedAutoMapResults.set(lockKey, result);
    return result;
  })();

  inFlightAutoMap.set(lockKey, task);
  try {
    return await task;
  } finally {
    if (inFlightAutoMap.get(lockKey) === task) {
      inFlightAutoMap.delete(lockKey);
    }
  }
}

async function arrayBufferToBase64(buffer: ArrayBuffer): Promise<string> {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/**
 * Reads metadata and content excerpts from the client's "MyBUK AI" cloud folder
 * (Google Drive or Microsoft OneDrive) so Jasper can ground answers in Drive files.
 */
export async function readMyBukAiDriveFolder(params: {
  accessToken: string;
  existingAiFolderId?: string;
  existingRootId?: string;
  maxFiles?: number;
  provider?: WorkspaceProvider;
}): Promise<DriveAiFolderReadResult> {
  const activeProvider = resolveProvider(params.provider);
  const aiFolder = await ensureMyBukAiFolder(
    params.accessToken,
    params.existingAiFolderId,
    params.existingRootId,
    activeProvider
  );

  const maxFiles = Math.min(20, Math.max(1, params.maxFiles || 12));
  const files: DriveAiFileContext[] = [];
  let inlineBinaryCount = 0;

  if (activeProvider === 'microsoft') {
    const list = await graphJson(
      `${GRAPH_BASE}/me/drive/items/${encodeURIComponent(aiFolder.aiFolderId)}/children?$top=${maxFiles}&$select=id,name,size,lastModifiedDateTime,webUrl,folder,file,@microsoft.graph.downloadUrl`,
      params.accessToken
    );
    const rawFiles: any[] = Array.isArray(list.value) ? list.value : [];
    for (const f of rawFiles) {
      if (!f.id || f.folder) continue;
      const id = String(f.id);
      const name = String(f.name || 'Untitled');
      const mimeType = String(f.file?.mimeType || 'application/octet-stream');
      const webViewLink = String(f.webUrl || getDriveFolderUrl(id, 'microsoft'));
      const modifiedTime = String(f.lastModifiedDateTime || '');
      const sizeBytes = Number(f.size || 0);
      const downloadUrl = f['@microsoft.graph.downloadUrl']
        ? String(f['@microsoft.graph.downloadUrl'])
        : `${GRAPH_BASE}/me/drive/items/${encodeURIComponent(id)}/content`;

      let textExcerpt = '';
      let inlineBase64: string | undefined;
      try {
        if (
          mimeType.startsWith('text/') ||
          mimeType === 'application/json' ||
          mimeType === 'application/csv' ||
          /\.(txt|csv|md|json)$/i.test(name)
        ) {
          if (!sizeBytes || sizeBytes <= 512 * 1024) {
            const res = await fetch(downloadUrl, {
              headers: f['@microsoft.graph.downloadUrl']
                ? undefined
                : { Authorization: `Bearer ${params.accessToken}` },
            });
            if (res.ok) textExcerpt = (await res.text()).slice(0, 8000);
          }
        } else if (
          inlineBinaryCount < 2 &&
          (mimeType === 'application/pdf' || mimeType.startsWith('image/')) &&
          sizeBytes > 0 &&
          sizeBytes <= 600_000
        ) {
          const res = await fetch(downloadUrl, {
            headers: f['@microsoft.graph.downloadUrl']
              ? undefined
              : { Authorization: `Bearer ${params.accessToken}` },
          });
          if (res.ok) {
            inlineBase64 = await arrayBufferToBase64(await res.arrayBuffer());
            inlineBinaryCount++;
          }
        }
      } catch {
        // Keep file entry even if excerpt download fails
      }

      files.push({
        id,
        name,
        mimeType,
        webViewLink,
        modifiedTime,
        ...(textExcerpt ? { textExcerpt } : {}),
        ...(inlineBase64 ? { inlineBase64 } : {}),
      });
    }

    return {
      aiFolderId: aiFolder.aiFolderId,
      aiFolderUrl: aiFolder.aiFolderUrl,
      files,
    };
  }

  const q = encodeURIComponent(`'${aiFolder.aiFolderId}' in parents and trashed = false`);
  const list = await driveJson(
    `https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=modifiedTime desc&pageSize=${maxFiles}&fields=files(id,name,mimeType,size,modifiedTime,webViewLink)`,
    params.accessToken
  );

  const rawFiles: any[] = Array.isArray(list.files) ? list.files : [];

  for (const f of rawFiles) {
    const id = String(f.id || '');
    const name = String(f.name || 'Untitled');
    const mimeType = String(f.mimeType || 'application/octet-stream');
    const webViewLink = String(
      f.webViewLink || `https://drive.google.com/file/d/${encodeURIComponent(id)}/view`
    );
    const modifiedTime = String(f.modifiedTime || '');
    const sizeBytes = Number(f.size || 0);

    if (!id || mimeType === FOLDER_MIME) continue;

    let textExcerpt = '';
    let inlineBase64: string | undefined;

    try {
      if (mimeType === 'application/vnd.google-apps.document') {
        const res = await fetch(
          `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}/export?mimeType=text/plain`,
          { headers: { Authorization: `Bearer ${params.accessToken}` } }
        );
        if (res.ok) textExcerpt = (await res.text()).slice(0, 8000);
      } else if (mimeType === 'application/vnd.google-apps.spreadsheet') {
        const res = await fetch(
          `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}/export?mimeType=text/csv`,
          { headers: { Authorization: `Bearer ${params.accessToken}` } }
        );
        if (res.ok) textExcerpt = (await res.text()).slice(0, 8000);
      } else if (mimeType === 'application/vnd.google-apps.presentation') {
        const res = await fetch(
          `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}/export?mimeType=text/plain`,
          { headers: { Authorization: `Bearer ${params.accessToken}` } }
        );
        if (res.ok) textExcerpt = (await res.text()).slice(0, 6000);
      } else if (
        mimeType.startsWith('text/') ||
        mimeType === 'application/json' ||
        mimeType === 'application/csv' ||
        /\.(txt|csv|md|json)$/i.test(name)
      ) {
        if (!sizeBytes || sizeBytes <= 512 * 1024) {
          const res = await fetch(
            `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media`,
            { headers: { Authorization: `Bearer ${params.accessToken}` } }
          );
          if (res.ok) textExcerpt = (await res.text()).slice(0, 8000);
        }
      } else if (
        inlineBinaryCount < 2 &&
        (mimeType === 'application/pdf' || mimeType.startsWith('image/')) &&
        sizeBytes > 0 &&
        sizeBytes <= 600_000
      ) {
        const res = await fetch(
          `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media`,
          { headers: { Authorization: `Bearer ${params.accessToken}` } }
        );
        if (res.ok) {
          const buf = await res.arrayBuffer();
          inlineBase64 = await arrayBufferToBase64(buf);
          inlineBinaryCount++;
        }
      }
    } catch {
      // Preserve file listing even if content download fails
    }

    files.push({
      id,
      name,
      mimeType,
      webViewLink,
      modifiedTime,
      ...(textExcerpt ? { textExcerpt } : {}),
      ...(inlineBase64 ? { inlineBase64 } : {}),
    });
  }

  return {
    aiFolderId: aiFolder.aiFolderId,
    aiFolderUrl: aiFolder.aiFolderUrl,
    files,
  };
}

export async function ensureMyBukDriveHierarchy(
  accessToken: string,
  existingRootId?: string,
  industries?: IndustryId[] | null,
  industryFallback?: IndustryId | null,
  provider?: WorkspaceProvider
): Promise<{
  rootFolderId: string;
  aiFolderId: string;
  folderMap: Record<string, string>;
}> {
  const activeProvider = resolveProvider(provider);
  const root = await ensureMyBukRootFolder(accessToken, existingRootId, activeProvider);
  const rootFolderId = root.rootFolderId;

  const folderMap: Record<string, string> = {
    [MYBUK_ROOT_FOLDER_NAME]: rootFolderId,
    MYBUK: rootFolderId,
  };

  for (const name of MYBUK_TOP_FOLDERS) {
    if (name === MYBUK_AI_FOLDER_NAME) continue;
    const res = await findOrCreateFolder(
      accessToken,
      name,
      rootFolderId,
      undefined,
      activeProvider
    );
    folderMap[name] = res.id;
    recordTrackedFolder(`${MYBUK_ROOT_FOLDER_NAME} / ${name}`, res.id, activeProvider, res.webUrl);
  }

  const aiFolder = await ensureMyBukAiFolder(
    accessToken,
    undefined,
    rootFolderId,
    activeProvider
  );
  folderMap[MYBUK_AI_FOLDER_NAME] = aiFolder.aiFolderId;

  const financialRecordsId = folderMap['Financial Records'];
  for (const yr of MYBUK_FINANCIAL_YEARS) {
    const res = await findOrCreateFolder(
      accessToken,
      yr,
      financialRecordsId,
      undefined,
      activeProvider
    );
    folderMap[`Financial Records/${yr}`] = res.id;
    recordTrackedFolder(
      `${MYBUK_ROOT_FOLDER_NAME} / Financial Records / ${yr}`,
      res.id,
      activeProvider,
      res.webUrl
    );
  }

  const industryFolderNames = [
    ...new Set(
      getIndustryProfiles(industries, industryFallback).flatMap(
        (profile) => profile.driveFolders
      )
    ),
  ];
  for (const folderName of industryFolderNames) {
    if (!folderMap[folderName]) {
      const res = await findOrCreateFolder(
        accessToken,
        folderName,
        rootFolderId,
        undefined,
        activeProvider
      );
      folderMap[folderName] = res.id;
      recordTrackedFolder(
        `${MYBUK_ROOT_FOLDER_NAME} / ${folderName}`,
        res.id,
        activeProvider,
        res.webUrl
      );
    }
  }

  return { rootFolderId, aiFolderId: aiFolder.aiFolderId, folderMap };
}

export async function uploadFileToDrive(params: {
  accessToken: string;
  folderId: string;
  file: File;
  provider?: WorkspaceProvider;
}): Promise<{ id: string; name: string; webViewLink: string }> {
  const activeProvider = resolveProvider(params.provider);

  if (activeProvider === 'microsoft') {
    const encodedName = encodeURIComponent(params.file.name);
    let uploaded: any;
    if (params.file.size <= 4 * 1024 * 1024) {
      const res = await fetch(
        `${GRAPH_BASE}/me/drive/items/${encodeURIComponent(params.folderId)}:/${encodedName}:/content`,
        {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${params.accessToken}`,
            'Content-Type': params.file.type || 'application/octet-stream',
          },
          body: params.file,
        }
      );
      uploaded = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(uploaded?.error?.message || `OneDrive upload failed (${res.status})`);
      }
    } else {
      const session = await graphJson(
        `${GRAPH_BASE}/me/drive/items/${encodeURIComponent(params.folderId)}:/${encodedName}:/createUploadSession`,
        params.accessToken,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            item: { '@microsoft.graph.conflictBehavior': 'rename', name: params.file.name },
          }),
        }
      );
      const res = await fetch(String(session.uploadUrl), {
        method: 'PUT',
        headers: {
          'Content-Length': String(params.file.size),
          'Content-Range': `bytes 0-${params.file.size - 1}/${params.file.size}`,
        },
        body: params.file,
      });
      uploaded = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(uploaded?.error?.message || `OneDrive upload failed (${res.status})`);
      }
    }

    const id = String(uploaded.id || '');
    return {
      id,
      name: String(uploaded.name || params.file.name),
      webViewLink: String(uploaded.webUrl || getDriveFolderUrl(id, 'microsoft')),
    };
  }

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

export interface InboxEmailMessage {
  id: string;
  threadId: string;
  internetMessageId?: string;
  references?: string;
  fromName: string;
  fromEmail: string;
  subject: string;
  receivedAt: string;
  snippet: string;
  bodyText: string;
  isUnread: boolean;
  provider: WorkspaceProvider;
}

function decodeBase64UrlUtf8(rawData: string): string {
  if (!rawData) return '';
  try {
    const normalized = rawData.replace(/-/g, '+').replace(/_/g, '/');
    const padLength = (4 - (normalized.length % 4)) % 4;
    const padded = normalized + '='.repeat(padLength);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  } catch {
    return '';
  }
}

function stripHtmlToPlainText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function extractPlainTextFromGmailPayload(payload: any): string {
  if (!payload) return '';
  const mime = String(payload.mimeType || '').toLowerCase();
  if (mime === 'text/plain' && payload.body?.data) {
    return decodeBase64UrlUtf8(String(payload.body.data)).trim();
  }
  if (Array.isArray(payload.parts) && payload.parts.length > 0) {
    for (const part of payload.parts) {
      const plain = extractPlainTextFromGmailPayload(part);
      if (plain) return plain;
    }
  }
  if (mime === 'text/html' && payload.body?.data) {
    return stripHtmlToPlainText(decodeBase64UrlUtf8(String(payload.body.data)));
  }
  if (payload.body?.data) {
    return decodeBase64UrlUtf8(String(payload.body.data)).trim();
  }
  return '';
}

function parseEmailAddressHeader(raw: string): { name: string; email: string } {
  const cleaned = String(raw || '').trim();
  const bracketMatch = cleaned.match(/^(?:"?([^"]*)"?\s*)?<([^>\s]+@[^>\s]+)>$/);
  if (bracketMatch) {
    return {
      name: (bracketMatch[1] || '').trim(),
      email: bracketMatch[2].trim().toLowerCase(),
    };
  }
  const emailMatch = cleaned.match(/([^\s<>]+@[^\s<>]+)/);
  if (emailMatch) {
    return {
      name: cleaned.replace(emailMatch[0], '').replace(/["<>]/g, '').trim(),
      email: emailMatch[1].trim().toLowerCase(),
    };
  }
  return { name: cleaned, email: '' };
}

function encodeRfc2047Subject(subject: string): string {
  if (!subject || /^[\x20-\x7E]*$/.test(subject)) return subject;
  const bytes = new TextEncoder().encode(subject);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return `=?UTF-8?B?${btoa(binary)}?=`;
}

export async function verifyMailboxConnection(params: {
  accessToken: string;
  provider?: WorkspaceProvider;
}): Promise<{ emailAddress: string; provider: WorkspaceProvider } | null> {
  const activeProvider = resolveProvider(params.provider);
  try {
    if (activeProvider === 'microsoft') {
      const res = await fetch(`${GRAPH_BASE}/me?$select=mail,userPrincipalName`, {
        headers: { Authorization: `Bearer ${params.accessToken}` },
      });
      if (!res.ok) return null;
      const json = await res.json().catch(() => ({}));
      return {
        emailAddress: String(json.mail || json.userPrincipalName || ''),
        provider: 'microsoft',
      };
    }

    const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
      headers: { Authorization: `Bearer ${params.accessToken}` },
    });
    if (!res.ok) return null;
    const json = await res.json().catch(() => ({}));
    return {
      emailAddress: String(json.emailAddress || ''),
      provider: 'google',
    };
  } catch {
    return null;
  }
}

export async function listInboxEmails(params: {
  accessToken: string;
  maxResults?: number;
  query?: string;
  provider?: WorkspaceProvider;
}): Promise<InboxEmailMessage[]> {
  const activeProvider = resolveProvider(params.provider);
  const maxResults = Math.min(20, Math.max(1, params.maxResults || 12));
  const fetchLimit = Math.min(35, maxResults * 3);

  if (activeProvider === 'microsoft') {
    const res = await fetch(
      `${GRAPH_BASE}/me/mailFolders/inbox/messages?$top=${fetchLimit}&$orderby=receivedDateTime desc&$select=id,conversationId,subject,from,replyTo,receivedDateTime,bodyPreview,body,internetMessageId,isRead,inferenceClassification,internetMessageHeaders`,
      {
        headers: { Authorization: `Bearer ${params.accessToken}` },
      }
    );
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        throw new Error(
          'Outlook inbox permission needs verification. Sign in again to allow Jasper to read incoming emails.'
        );
      }
      throw new Error(json?.error?.message || `Outlook inbox read failed (${res.status})`);
    }

    const items: any[] = Array.isArray(json.value) ? json.value : [];
    const results: InboxEmailMessage[] = [];
    for (const m of items) {
      if (!m?.id) continue;
      const rawFromEmail = String(m.from?.emailAddress?.address || '').trim().toLowerCase();
      const rawReplyTo = Array.isArray(m.replyTo) && m.replyTo[0]?.emailAddress?.address
        ? String(m.replyTo[0].emailAddress.address).trim().toLowerCase()
        : '';
      const fromEmail = rawReplyTo || rawFromEmail;
      if (!fromEmail) continue;
      const fromName = String(
        m.replyTo?.[0]?.emailAddress?.name || m.from?.emailAddress?.name || fromEmail || 'Sender'
      ).trim();
      const rawBody = String(m.body?.content || m.bodyPreview || '');
      const bodyText =
        String(m.body?.contentType || '').toLowerCase() === 'html'
          ? stripHtmlToPlainText(rawBody)
          : rawBody.trim();
      const subject = String(m.subject || '(No subject)');
      const snippet = String(m.bodyPreview || bodyText).slice(0, 240);
      const headers = Array.isArray(m.internetMessageHeaders) ? m.internetMessageHeaders : [];

      const verdict = classifyEmailForReply({
        fromEmail: rawFromEmail || fromEmail,
        replyToEmail: rawReplyTo || undefined,
        fromName,
        subject,
        bodyText,
        snippet,
        headers,
        inferenceClassification: m.inferenceClassification ? String(m.inferenceClassification) : undefined,
      });
      if (!verdict.replyEligible) continue;

      results.push({
        id: String(m.id),
        threadId: String(m.conversationId || m.id),
        internetMessageId: m.internetMessageId ? String(m.internetMessageId) : undefined,
        fromName,
        fromEmail,
        subject,
        receivedAt: String(m.receivedDateTime || ''),
        snippet,
        bodyText: bodyText.slice(0, 2500),
        isUnread: !Boolean(m.isRead),
        provider: 'microsoft' as const,
      });
      if (results.length >= maxResults) break;
    }
    return results;
  }

  const q = encodeURIComponent(
    params.query ||
      'in:inbox -category:promotions -category:social -category:forums -from:noreply -from:no-reply -from:donotreply -from:do-not-reply -from:mailer-daemon'
  );
  const listRes = await fetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${q}&maxResults=${fetchLimit}`,
    {
      headers: { Authorization: `Bearer ${params.accessToken}` },
    }
  );
  const listJson = await listRes.json().catch(() => ({}));
  if (!listRes.ok) {
    const errMsg = String(listJson?.error?.message || '');
    if (
      listRes.status === 401 ||
      listRes.status === 403 ||
      /insufficient|scope|permission/i.test(errMsg)
    ) {
      throw new Error(
        'Could not read Gmail inbox. Click Refresh to sync your incoming emails.'
      );
    }
    throw new Error(errMsg || `Gmail inbox read failed (${listRes.status})`);
  }

  const refs: Array<{ id: string; threadId?: string }> = Array.isArray(listJson.messages)
    ? listJson.messages
    : [];
  if (refs.length === 0) return [];

  const details = await Promise.all(
    refs.slice(0, fetchLimit).map(async (ref) => {
      try {
        const msgRes = await fetch(
          `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(ref.id)}?format=full`,
          { headers: { Authorization: `Bearer ${params.accessToken}` } }
        );
        if (!msgRes.ok) return null;
        return await msgRes.json();
      } catch {
        return null;
      }
    })
  );

  const parsed: InboxEmailMessage[] = [];
  for (const msg of details) {
    if (!msg?.id) continue;
    const headers: Array<{ name?: string; value?: string }> = Array.isArray(msg.payload?.headers)
      ? msg.payload.headers
      : [];
    const headerVal = (name: string) =>
      headers.find((h) => String(h.name || '').toLowerCase() === name.toLowerCase())?.value || '';

    const rawFromParsed = parseEmailAddressHeader(headerVal('From'));
    const replyToParsed = parseEmailAddressHeader(headerVal('Reply-To'));
    const fromParsed = replyToParsed.email ? replyToParsed : rawFromParsed;
    if (!fromParsed.email) continue;

    const subject = headerVal('Subject') || '(No subject)';
    const dateRaw = headerVal('Date');
    const internalMs = Number(msg.internalDate || 0);
    const receivedAt = internalMs
      ? new Date(internalMs).toISOString()
      : dateRaw
        ? new Date(dateRaw).toISOString()
        : '';
    const bodyText = (
      extractPlainTextFromGmailPayload(msg.payload) ||
      String(msg.snippet || '')
    ).slice(0, 2500);
    const snippet = String(msg.snippet || bodyText).slice(0, 240);
    const labelIds: string[] = Array.isArray(msg.labelIds) ? msg.labelIds : [];

    const verdict = classifyEmailForReply({
      fromEmail: rawFromParsed.email || fromParsed.email,
      replyToEmail: replyToParsed.email || undefined,
      fromName: fromParsed.name || rawFromParsed.name,
      subject,
      bodyText,
      snippet,
      headers,
      labelIds,
    });
    if (!verdict.replyEligible) continue;

    parsed.push({
      id: String(msg.id),
      threadId: String(msg.threadId || refThreadFallback(msg)),
      internetMessageId: headerVal('Message-ID') || headerVal('Message-Id') || undefined,
      references: headerVal('References') || undefined,
      fromName: fromParsed.name || fromParsed.email,
      fromEmail: fromParsed.email,
      subject,
      receivedAt,
      snippet,
      bodyText,
      isUnread: labelIds.includes('UNREAD'),
      provider: 'google',
    });
    if (parsed.length >= maxResults) break;
  }

  return parsed;
}

export const listCustomerInboxEmails = listInboxEmails;

function refThreadFallback(msg: any): string {
  return String(msg.threadId || msg.id || '');
}

export async function sendWorkspaceEmail(params: {
  accessToken: string;
  toEmail: string;
  fromEmail?: string;
  fromName?: string;
  expectedFromEmail?: string;
  subject: string;
  bodyText: string;
  attachments?: Array<{
    fileName: string;
    mimeType?: string;
    base64: string;
  }>;
  threadId?: string;
  inReplyToMessageId?: string;
  references?: string;
  replyToGraphMessageId?: string;
  provider?: WorkspaceProvider;
}): Promise<{ id: string; threadId?: string }> {
  const activeProvider = resolveProvider(params.provider);
  const expectedEmail = String(params.expectedFromEmail || '').trim().toLowerCase();
  if (expectedEmail) {
    const mailbox = await verifyMailboxConnection({
      accessToken: params.accessToken,
      provider: activeProvider,
    }).catch(() => null);
    const activeEmail = String(mailbox?.emailAddress || '').trim().toLowerCase();
    if (activeEmail && activeEmail !== expectedEmail) {
      throw new Error(
        `Connected mailbox (${activeEmail}) does not match the registered business email (${expectedEmail}). Reconnect ${expectedEmail} before sending.`
      );
    }
  }

  if (activeProvider === 'microsoft') {
    if (params.replyToGraphMessageId) {
      const replyRes = await fetch(
        `${GRAPH_BASE}/me/messages/${encodeURIComponent(params.replyToGraphMessageId)}/reply`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${params.accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            message: {
              subject: params.subject,
              toRecipients: [
                {
                  emailAddress: {
                    address: params.toEmail,
                  },
                },
              ],
            },
            comment: params.bodyText,
          }),
        }
      );
      if (replyRes.ok) {
        return {
          id: `outlook-reply-${Date.now()}`,
          threadId: params.threadId,
        };
      }
    }

    const res = await fetch(`${GRAPH_BASE}/me/sendMail`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        message: {
          subject: params.subject,
          body: {
            contentType: 'Text',
            content: params.bodyText,
          },
          toRecipients: [
            {
              emailAddress: {
                address: params.toEmail,
              },
            },
          ],
          ...(params.attachments?.length
            ? {
                attachments: params.attachments.map((attachment) => ({
                  '@odata.type': '#microsoft.graph.fileAttachment',
                  name: attachment.fileName,
                  contentType: attachment.mimeType || 'application/octet-stream',
                  contentBytes: String(attachment.base64).replace(/^data:[^;]+;base64,/i, ''),
                })),
              }
            : {}),
        },
        saveToSentItems: true,
      }),
    });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      throw new Error(json?.error?.message || `Outlook mail send failed (${res.status})`);
    }
    return { id: `outlook-${Date.now()}` };
  }

  const normalizedSubject =
    (params.inReplyToMessageId || params.threadId) && !/^\s*re:/i.test(params.subject)
      ? `Re: ${params.subject}`
      : params.subject;

  const referenceChain = [params.references, params.inReplyToMessageId]
    .map((v) => String(v || '').trim())
    .filter(Boolean)
    .join(' ');

  const attachmentBlocks = (params.attachments || []).map((attachment) => {
    const fileName = attachment.fileName.replace(/[\r\n"]/g, '_');
    const mimeType = attachment.mimeType || 'application/octet-stream';
    const base64 = String(attachment.base64).replace(/^data:[^;]+;base64,/i, '');
    return [
      `--mybuk_boundary`,
      `Content-Type: ${mimeType}; name="${fileName}"`,
      'Content-Transfer-Encoding: base64',
      `Content-Disposition: attachment; filename="${fileName}"`,
      '',
      base64,
      '',
    ].join('\r\n');
  });

  const sanitizedFromEmail = String(params.fromEmail || '').replace(/[\r\n<>]/g, '').trim();
  const sanitizedFromName = String(params.fromName || '').replace(/[\r\n"]/g, '').trim();
  const fromHeader = sanitizedFromEmail
    ? `From: ${sanitizedFromName ? `"${sanitizedFromName}" <${sanitizedFromEmail}>` : sanitizedFromEmail}`
    : '';

  const rawHeaders = [
    ...(fromHeader ? [fromHeader] : []),
    `To: ${params.toEmail}`,
    `Subject: ${encodeRfc2047Subject(normalizedSubject)}`,
    ...(params.inReplyToMessageId ? [`In-Reply-To: ${params.inReplyToMessageId}`] : []),
    ...(referenceChain ? [`References: ${referenceChain}`] : []),
    'MIME-Version: 1.0',
    ...(attachmentBlocks.length
      ? [
          'Content-Type: multipart/mixed; boundary="mybuk_boundary"',
          '',
          '--mybuk_boundary',
          'Content-Type: text/plain; charset="UTF-8"',
          'Content-Transfer-Encoding: 8bit',
          '',
          params.bodyText,
          '',
          ...attachmentBlocks,
          '--mybuk_boundary--',
        ]
      : [
          'Content-Type: text/plain; charset="UTF-8"',
          '',
          params.bodyText,
        ]),
  ].join('\r\n');

  const bytes = new TextEncoder().encode(rawHeaders);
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
    body: JSON.stringify({
      raw: encoded,
      ...(params.threadId ? { threadId: params.threadId } : {}),
    }),
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json?.error?.message || `Gmail send failed (${res.status})`);
  }
  return {
    id: String(json.id || ''),
    threadId: json.threadId ? String(json.threadId) : params.threadId,
  };
}

export async function sendEmailViaGmail(params: {
  accessToken: string;
  toEmail: string;
  subject: string;
  bodyText: string;
  threadId?: string;
  inReplyToMessageId?: string;
  references?: string;
}): Promise<{ id: string; threadId?: string }> {
  return sendWorkspaceEmail(params);
}

export async function listDriveFolderChildren(params: {
  accessToken: string;
  folderId: string;
  maxItems?: number;
  provider?: WorkspaceProvider;
}): Promise<{ folders: DriveEntryItem[]; files: DriveEntryItem[] }> {
  const activeProvider = resolveProvider(params.provider);
  const pageSize = Math.min(200, Math.max(1, params.maxItems || 100));

  if (activeProvider === 'microsoft') {
    const list = await graphJson(
      `${GRAPH_BASE}/me/drive/items/${encodeURIComponent(params.folderId)}/children?$top=${pageSize}&$select=id,name,size,lastModifiedDateTime,webUrl,folder,file,parentReference`,
      params.accessToken
    );
    const raw: any[] = Array.isArray(list.value) ? list.value : [];
    const folders: DriveEntryItem[] = [];
    const files: DriveEntryItem[] = [];

    for (const f of raw) {
      const id = String(f.id || '');
      if (!id) continue;
      const isFolder = Boolean(f.folder);
      const mimeType = isFolder
        ? FOLDER_MIME
        : String(f.file?.mimeType || 'application/octet-stream');
      const webViewLink = String(f.webUrl || getDriveFolderUrl(id, 'microsoft'));
      if (isFolder) folderWebUrlCache.set(`microsoft::${id}`, webViewLink);
      const entry: DriveEntryItem = {
        id,
        name: String(f.name || 'Untitled'),
        mimeType,
        isFolder,
        sizeBytes: Number(f.size || 0),
        modifiedTime: String(f.lastModifiedDateTime || ''),
        webViewLink,
        parentId: String(f.parentReference?.id || params.folderId),
      };
      if (isFolder) folders.push(entry);
      else files.push(entry);
    }

    folders.sort((a, b) => a.name.localeCompare(b.name));
    files.sort((a, b) => a.name.localeCompare(b.name));
    return { folders, files };
  }

  const q = encodeURIComponent(`'${params.folderId}' in parents and trashed = false`);
  const list = await driveJson(
    `https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=folder,name&pageSize=${pageSize}&fields=files(id,name,mimeType,size,modifiedTime,webViewLink,parents)`,
    params.accessToken
  );

  const raw: any[] = Array.isArray(list.files) ? list.files : [];
  const folders: DriveEntryItem[] = [];
  const files: DriveEntryItem[] = [];

  for (const f of raw) {
    const id = String(f.id || '');
    if (!id) continue;
    const mimeType = String(f.mimeType || 'application/octet-stream');
    const isFolder = mimeType === FOLDER_MIME;
    const entry: DriveEntryItem = {
      id,
      name: String(f.name || 'Untitled'),
      mimeType,
      isFolder,
      sizeBytes: Number(f.size || 0),
      modifiedTime: String(f.modifiedTime || ''),
      webViewLink: String(
        f.webViewLink ||
          (isFolder
            ? getDriveFolderUrl(id, 'google')
            : `https://drive.google.com/file/d/${encodeURIComponent(id)}/view`)
      ),
      parentId: Array.isArray(f.parents) && f.parents[0] ? String(f.parents[0]) : params.folderId,
    };
    if (isFolder) {
      folders.push(entry);
    } else {
      files.push(entry);
    }
  }

  return { folders, files };
}

export async function mapMyBukDriveTree(params: {
  accessToken: string;
  existingRootId?: string;
  existingAiFolderId?: string;
  maxDepth?: number;
  provider?: WorkspaceProvider;
}): Promise<{
  rootFolderId: string;
  aiFolderId: string;
  tree: DriveTreeNode;
  nodesById: Record<string, DriveTreeNode>;
  totalFolders: number;
  totalFiles: number;
}> {
  const activeProvider = resolveProvider(params.provider);
  const root = await ensureMyBukRootFolder(
    params.accessToken,
    params.existingRootId,
    activeProvider
  );
  const aiRes = await ensureMyBukAiFolder(
    params.accessToken,
    params.existingAiFolderId,
    root.rootFolderId,
    activeProvider
  );

  const maxDepth = Math.min(3, Math.max(1, params.maxDepth || 2));
  const nodesById: Record<string, DriveTreeNode> = {};
  let totalFolders = 1;
  let totalFiles = 0;

  const buildNode = async (
    folderId: string,
    name: string,
    path: string,
    depth: number
  ): Promise<DriveTreeNode> => {
    const folderUrl = getDriveFolderUrl(folderId, activeProvider);
    recordTrackedFolder(path, folderId, activeProvider, folderUrl);
    const { folders, files } = await listDriveFolderChildren({
      accessToken: params.accessToken,
      folderId,
      maxItems: 100,
      provider: activeProvider,
    });
    totalFiles += files.length;

    let subfolders: DriveTreeNode[] = [];
    if (depth < maxDepth && folders.length > 0 && totalFolders < 50) {
      const slice = folders.slice(0, Math.max(0, 50 - totalFolders));
      totalFolders += slice.length;
      subfolders = await Promise.all(
        slice.map((sf) => buildNode(sf.id, sf.name, `${path} / ${sf.name}`, depth + 1))
      );
    } else {
      totalFolders += folders.length;
      subfolders = folders.map((sf) => {
        const subPath = `${path} / ${sf.name}`;
        recordTrackedFolder(subPath, sf.id, activeProvider, sf.webViewLink);
        const leaf: DriveTreeNode = {
          id: sf.id,
          name: sf.name,
          path: subPath,
          webViewLink: sf.webViewLink,
          isAiFolder: sf.id === aiRes.aiFolderId || sf.name === MYBUK_AI_FOLDER_NAME,
          fileCount: 0,
          subfolders: [],
          files: [],
        };
        nodesById[leaf.id] = leaf;
        return leaf;
      });
    }

    const node: DriveTreeNode = {
      id: folderId,
      name,
      path,
      webViewLink: folderUrl,
      isAiFolder: folderId === aiRes.aiFolderId || name === MYBUK_AI_FOLDER_NAME,
      fileCount: files.length,
      subfolders,
      files,
    };
    nodesById[node.id] = node;
    return node;
  };

  const tree = await buildNode(root.rootFolderId, MYBUK_ROOT_FOLDER_NAME, MYBUK_ROOT_FOLDER_NAME, 0);

  return {
    rootFolderId: root.rootFolderId,
    aiFolderId: aiRes.aiFolderId,
    tree,
    nodesById,
    totalFolders,
    totalFiles,
  };
}

export async function searchDriveWorkspaceFiles(params: {
  accessToken: string;
  queryText: string;
  maxResults?: number;
  provider?: WorkspaceProvider;
}): Promise<DriveEntryItem[]> {
  const activeProvider = resolveProvider(params.provider);
  const clean = params.queryText.trim().replace(/'/g, "\\'");
  if (!clean) return [];
  const pageSize = Math.min(50, Math.max(1, params.maxResults || 25));

  if (activeProvider === 'microsoft') {
    const list = await graphJson(
      `${GRAPH_BASE}/me/drive/root/search(q='${encodeURIComponent(params.queryText.trim())}')?$top=${pageSize}&$select=id,name,size,lastModifiedDateTime,webUrl,folder,file,parentReference`,
      params.accessToken
    );
    const raw: any[] = Array.isArray(list.value) ? list.value : [];
    return raw
      .filter((f) => Boolean(f.id))
      .map((f) => {
        const id = String(f.id);
        const isFolder = Boolean(f.folder);
        return {
          id,
          name: String(f.name || 'Untitled'),
          mimeType: isFolder
            ? FOLDER_MIME
            : String(f.file?.mimeType || 'application/octet-stream'),
          isFolder,
          sizeBytes: Number(f.size || 0),
          modifiedTime: String(f.lastModifiedDateTime || ''),
          webViewLink: String(f.webUrl || getDriveFolderUrl(id, 'microsoft')),
          parentId: f.parentReference?.id ? String(f.parentReference.id) : undefined,
        };
      });
  }

  const q = encodeURIComponent(`name contains '${clean}' and trashed = false`);
  const list = await driveJson(
    `https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=modifiedTime desc&pageSize=${pageSize}&fields=files(id,name,mimeType,size,modifiedTime,webViewLink,parents)`,
    params.accessToken
  );

  const raw: any[] = Array.isArray(list.files) ? list.files : [];
  return raw
    .filter((f) => Boolean(f.id))
    .map((f) => {
      const id = String(f.id);
      const mimeType = String(f.mimeType || 'application/octet-stream');
      const isFolder = mimeType === FOLDER_MIME;
      return {
        id,
        name: String(f.name || 'Untitled'),
        mimeType,
        isFolder,
        sizeBytes: Number(f.size || 0),
        modifiedTime: String(f.modifiedTime || ''),
        webViewLink: String(
          f.webViewLink ||
            (isFolder
              ? getDriveFolderUrl(id, 'google')
              : `https://drive.google.com/file/d/${encodeURIComponent(id)}/view`)
        ),
        parentId: Array.isArray(f.parents) && f.parents[0] ? String(f.parents[0]) : undefined,
      };
    });
}

export async function createDriveSubfolder(params: {
  accessToken: string;
  parentFolderId: string;
  parentPath: string;
  name: string;
  provider?: WorkspaceProvider;
}): Promise<DriveEntryItem> {
  const activeProvider = resolveProvider(params.provider);
  const cleanName = params.name.trim();
  if (!cleanName) throw new Error('Folder name is required.');

  if (activeProvider === 'microsoft') {
    const created = await graphJson(
      `${GRAPH_BASE}/me/drive/items/${encodeURIComponent(params.parentFolderId)}/children`,
      params.accessToken,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: cleanName,
          folder: {},
          '@microsoft.graph.conflictBehavior': 'rename',
        }),
      }
    );
    const id = String(created.id || '');
    const fullPath = `${params.parentPath} / ${cleanName}`;
    const webUrl = String(created.webUrl || getDriveFolderUrl(id, 'microsoft'));
    folderIdCache.set(`microsoft::${params.parentFolderId}::${cleanName}`, id);
    recordTrackedFolder(fullPath, id, 'microsoft', webUrl);
    return {
      id,
      name: String(created.name || cleanName),
      mimeType: FOLDER_MIME,
      isFolder: true,
      sizeBytes: 0,
      modifiedTime: String(created.lastModifiedDateTime || new Date().toISOString()),
      webViewLink: webUrl,
      parentId: params.parentFolderId,
    };
  }

  const created = await driveJson(
    'https://www.googleapis.com/drive/v3/files?fields=id,name,mimeType,modifiedTime,webViewLink,parents',
    params.accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: cleanName,
        mimeType: FOLDER_MIME,
        parents: [params.parentFolderId],
      }),
    }
  );

  const id = String(created.id || '');
  const fullPath = `${params.parentPath} / ${cleanName}`;
  const webUrl = String(created.webViewLink || getDriveFolderUrl(id, 'google'));
  folderIdCache.set(`google::${params.parentFolderId}::${cleanName}`, id);
  recordTrackedFolder(fullPath, id, 'google', webUrl);

  return {
    id,
    name: String(created.name || cleanName),
    mimeType: FOLDER_MIME,
    isFolder: true,
    sizeBytes: 0,
    modifiedTime: String(created.modifiedTime || new Date().toISOString()),
    webViewLink: webUrl,
    parentId: params.parentFolderId,
  };
}

export async function renameDriveEntry(params: {
  accessToken: string;
  itemId: string;
  name: string;
  provider?: WorkspaceProvider;
}): Promise<DriveEntryItem> {
  const activeProvider = resolveProvider(params.provider);
  const cleanId = String(params.itemId || '').trim();
  const cleanName = String(params.name || '').trim();
  if (!cleanId) throw new Error('Missing folder or file ID.');
  if (!cleanName) throw new Error('Name is required.');
  if (cleanName.length > 120) throw new Error('Name must be 120 characters or fewer.');

  if (activeProvider === 'microsoft') {
    const renamed = await graphJson(
      `${GRAPH_BASE}/me/drive/items/${encodeURIComponent(cleanId)}`,
      params.accessToken,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: cleanName }),
      }
    );
    clearDriveFolderCache();
    return {
      id: String(renamed.id || cleanId),
      name: String(renamed.name || cleanName),
      mimeType: Boolean(renamed.folder) ? FOLDER_MIME : String(renamed.file?.mimeType || 'application/octet-stream'),
      isFolder: Boolean(renamed.folder),
      sizeBytes: Number(renamed.size || 0),
      modifiedTime: String(renamed.lastModifiedDateTime || ''),
      webViewLink: String(renamed.webUrl || getDriveFolderUrl(cleanId, 'microsoft')),
      parentId: String(renamed.parentReference?.id || ''),
    };
  }

  const renamed = await driveJson(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(cleanId)}?fields=id,name,mimeType,size,modifiedTime,webViewLink,parents`,
    params.accessToken,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: cleanName }),
    }
  );
  clearDriveFolderCache();
  return {
    id: String(renamed.id || cleanId),
    name: String(renamed.name || cleanName),
    mimeType: String(renamed.mimeType || 'application/octet-stream'),
    isFolder: String(renamed.mimeType || '') === FOLDER_MIME,
    sizeBytes: Number(renamed.size || 0),
    modifiedTime: String(renamed.modifiedTime || ''),
    webViewLink: String(renamed.webViewLink || getDriveFolderUrl(cleanId, 'google')),
    parentId: Array.isArray(renamed.parents) && renamed.parents[0] ? String(renamed.parents[0]) : undefined,
  };
}

export async function deleteDriveEntry(params: {
  accessToken: string;
  itemId: string;
  isFolder?: boolean;
  provider?: WorkspaceProvider;
}): Promise<void> {
  const activeProvider = resolveProvider(params.provider);
  const cleanId = String(params.itemId || '').trim();
  if (!cleanId) {
    throw new Error('Missing file or folder ID.');
  }

  if (activeProvider === 'microsoft') {
    const res = await fetch(
      `${GRAPH_BASE}/me/drive/items/${encodeURIComponent(cleanId)}`,
      {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${params.accessToken}`,
        },
      }
    );
    if (!res.ok && res.status !== 404) {
      const json = await res.json().catch(() => ({}));
      throw new Error(
        json?.error?.message || `Failed to delete item in OneDrive (${res.status}).`
      );
    }
    clearDriveFolderCache();
    return;
  }

  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(cleanId)}`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ trashed: true }),
    }
  );
  if (!res.ok && res.status !== 404) {
    const json = await res.json().catch(() => ({}));
    if (res.status === 403 || res.status === 404) {
      throw new Error(
        json?.error?.message ||
          `Google Drive denied deleting this ${params.isFolder ? 'folder' : 'file'}. Items created outside MyBUK may need to be deleted directly in Google Drive.`
      );
    }
    throw new Error(
      json?.error?.message || `Failed to move item to Google Drive Trash (${res.status}).`
    );
  }
  clearDriveFolderCache();
}

