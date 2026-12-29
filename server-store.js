import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MAP_COLLECTIONS = [
  ['users', 'srv_users'],
  ['handles', 'srv_handles'],
  ['tokens', 'srv_tokens'],
  ['conversations', 'srv_conversations'],
  ['members', 'srv_members'],
  ['convState', 'srv_convState'],
  ['prefs', 'srv_prefs'],
  ['stars', 'srv_stars'],
  ['statuses', 'srv_statuses'],
  ['contacts', 'srv_contacts'],
  ['invites', 'srv_invites'],
  ['calls', 'srv_calls'],
];

const MESSAGES_COLLECTION = 'srv_messages';
const MEDIA_COLLECTION = 'srv_media';
const MEDIA_CHUNKS_COLLECTION = 'srv_media_chunks';
const MEDIA_CHUNK_SIZE = 600_000;
const COMMIT_BATCH_LIMIT = 400;

function readFirebaseConfig() {
  try {
    const cfgPath = path.join(__dirname, 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      return JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    }
  } catch {
    // ignore missing config
  }
  return {};
}

function encodeDocId(raw) {
  const encoded = encodeURIComponent(String(raw)).replace(/\./g, '%2E');
  if (!encoded || encoded.startsWith('__')) return `k_${encoded}`;
  return encoded;
}

function decodeDocId(id) {
  const normalized = id.startsWith('k___') ? id.slice(2) : id;
  try {
    return decodeURIComponent(normalized);
  } catch {
    return normalized;
  }
}

export function createChatStorage({ dataDir, emptyStore }) {
  const cfg = readFirebaseConfig();
  const projectId =
    process.env.CHAT_FIRESTORE_PROJECT ||
    process.env.GOOGLE_CLOUD_PROJECT ||
    cfg.projectId ||
    '';
  const databaseId =
    process.env.CHAT_FIRESTORE_DATABASE ||
    cfg.firestoreDatabaseId ||
    '(default)';

  const explicitMode = (process.env.CHAT_STORAGE || '').toLowerCase();
  const useFirestore =
    explicitMode === 'firestore' ||
    (explicitMode !== 'file' && Boolean(process.env.K_SERVICE) && Boolean(projectId));

  const storePath = path.join(dataDir, 'chat-store.json');
  const mediaDir = path.join(dataDir, 'media');
  const docRoot = `projects/${projectId}/databases/${databaseId}/documents`;
  const apiBase = `https://firestore.googleapis.com/v1/${docRoot}`;

  let tokenCache = { accessToken: '', expiresAt: 0 };
  let syncedDocs = new Map();
  let persistTimer = null;
  let flushInFlight = null;
  let dirtyDuringFlush = false;
  let firestoreReady = false;
  let lastError = null;
  let activeStoreRef = null;

  function ensureDataDirs() {
    fs.mkdirSync(mediaDir, { recursive: true });
  }

  async function getAccessToken(forceRefresh = false) {
    if (!forceRefresh && tokenCache.accessToken && Date.now() < tokenCache.expiresAt - 60_000) {
      return tokenCache.accessToken;
    }
    if (process.env.CHAT_FIRESTORE_TOKEN) {
      return process.env.CHAT_FIRESTORE_TOKEN;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(
        'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',
        {
          headers: { 'Metadata-Flavor': 'Google' },
          signal: controller.signal,
        }
      );
      if (!res.ok) {
        throw new Error(`Metadata token error (${res.status})`);
      }
      const data = await res.json();
      tokenCache = {
        accessToken: data.access_token,
        expiresAt: Date.now() + Number(data.expires_in || 3000) * 1000,
      };
      return tokenCache.accessToken;
    } finally {
      clearTimeout(timer);
    }
  }

  async function fsFetch(url, options = {}, retried = false) {
    const accessToken = await getAccessToken(retried);
    const res = await fetch(url, {
      ...options,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
    });
    if (res.status === 401 && !retried) {
      return fsFetch(url, options, true);
    }
    return res;
  }

  async function listCollection(collectionId) {
    const docs = [];
    let pageToken = '';
    do {
      const qs = new URLSearchParams({ pageSize: '300' });
      if (pageToken) qs.set('pageToken', pageToken);
      const res = await fsFetch(`${apiBase}/${collectionId}?${qs.toString()}`);
      if (res.status === 404) break;
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`Firestore list ${collectionId} failed (${res.status}): ${text.slice(0, 240)}`);
      }
      const data = await res.json();
      if (Array.isArray(data.documents)) {
        for (const doc of data.documents) docs.push(doc);
      }
      pageToken = data.nextPageToken || '';
    } while (pageToken);
    return docs;
  }

  async function getDoc(relPath) {
    const res = await fsFetch(`${apiBase}/${relPath}`);
    if (res.status === 404) return null;
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Firestore get ${relPath} failed (${res.status}): ${text.slice(0, 240)}`);
    }
    return res.json();
  }

  async function commitWrites(writes) {
    for (let i = 0; i < writes.length; i += COMMIT_BATCH_LIMIT) {
      const slice = writes.slice(i, i + COMMIT_BATCH_LIMIT);
      const res = await fsFetch(`${apiBase}:commit`, {
        method: 'POST',
        body: JSON.stringify({ writes: slice }),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`Firestore commit failed (${res.status}): ${text.slice(0, 300)}`);
      }
    }
  }

  function snapshotStoreDocs(store) {
    const next = new Map();
    for (const [key, collectionId] of MAP_COLLECTIONS) {
      const map = store[key];
      if (!map || typeof map !== 'object') continue;
      for (const [entryKey, value] of Object.entries(map)) {
        if (value === undefined) continue;
        const docRel = `${collectionId}/${encodeDocId(entryKey)}`;
        next.set(docRel, JSON.stringify(value));
      }
    }
    const messagesByConv = store.messages || {};
    for (const [convId, list] of Object.entries(messagesByConv)) {
      if (!Array.isArray(list)) continue;
      for (const msg of list) {
        if (!msg || !msg.id) continue;
        const docId = encodeDocId(`${convId}__msg__${msg.id}`);
        next.set(`${MESSAGES_COLLECTION}/${docId}`, JSON.stringify(msg));
      }
    }
    return next;
  }

  function writeLocalFile(store) {
    try {
      ensureDataDirs();
      const tmp = `${storePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(store));
      fs.renameSync(tmp, storePath);
    } catch (err) {
      console.error('local persist failed', err);
    }
  }

  async function flushFirestore(store) {
    if (!useFirestore || !store) return;
    if (flushInFlight) {
      dirtyDuringFlush = true;
      return flushInFlight;
    }
    const run = async () => {
      do {
        dirtyDuringFlush = false;
        const nextDocs = snapshotStoreDocs(store);
        const writes = [];
        for (const [docRel, payload] of nextDocs.entries()) {
          if (syncedDocs.get(docRel) !== payload) {
            writes.push({
              update: {
                name: `${docRoot}/${docRel}`,
                fields: {
                  payload: { stringValue: payload },
                  updatedAt: { integerValue: String(Date.now()) },
                },
              },
            });
          }
        }
        for (const docRel of syncedDocs.keys()) {
          if (!nextDocs.has(docRel)) {
            writes.push({ delete: `${docRoot}/${docRel}` });
          }
        }
        if (writes.length > 0) {
          await commitWrites(writes);
          syncedDocs = nextDocs;
        }
        firestoreReady = true;
        lastError = null;
      } while (dirtyDuringFlush);
    };
    flushInFlight = run()
      .catch((err) => {
        lastError = err instanceof Error ? err.message : String(err);
        console.error('firestore persist failed:', lastError);
      })
      .finally(() => {
        flushInFlight = null;
      });
    return flushInFlight;
  }

  async function loadInto(store) {
    activeStoreRef = store;
    ensureDataDirs();

    if (!useFirestore) {
      try {
        if (fs.existsSync(storePath)) {
          const raw = JSON.parse(fs.readFileSync(storePath, 'utf8'));
          Object.assign(store, emptyStore(), raw);
        }
      } catch (err) {
        console.error('local load failed:', err);
      }
      return;
    }

    try {
      const fresh = emptyStore();
      const loadedSnapshot = new Map();

      const mapResults = await Promise.all(
        MAP_COLLECTIONS.map(async ([key, collectionId]) => ({
          key,
          collectionId,
          docs: await listCollection(collectionId),
        }))
      );

      for (const { key, collectionId, docs } of mapResults) {
        for (const doc of docs) {
          const payload = doc.fields?.payload?.stringValue;
          if (typeof payload !== 'string') continue;
          const docId = doc.name.split('/').pop() || '';
          const entryKey = decodeDocId(docId);
          try {
            fresh[key][entryKey] = JSON.parse(payload);
            loadedSnapshot.set(`${collectionId}/${docId}`, payload);
          } catch {
            // skip malformed record
          }
        }
      }

      const messageDocs = await listCollection(MESSAGES_COLLECTION);
      for (const doc of messageDocs) {
        const payload = doc.fields?.payload?.stringValue;
        if (typeof payload !== 'string') continue;
        const docId = doc.name.split('/').pop() || '';
        try {
          const msg = JSON.parse(payload);
          const convId = msg?.conversationId;
          if (!convId || !msg?.id) continue;
          if (!fresh.messages[convId]) fresh.messages[convId] = [];
          fresh.messages[convId].push(msg);
          loadedSnapshot.set(`${MESSAGES_COLLECTION}/${docId}`, payload);
        } catch {
          // skip malformed message
        }
      }

      for (const list of Object.values(fresh.messages)) {
        list.sort((a, b) => (a.seq || 0) - (b.seq || 0) || (a.createdAt || 0) - (b.createdAt || 0));
      }

      Object.assign(store, fresh);
      syncedDocs = loadedSnapshot;
      firestoreReady = true;
      lastError = null;
      console.log(
        `[storage] Firestore loaded (${projectId}/${databaseId}): ${Object.keys(store.users).length} users, ${Object.keys(store.conversations).length} conversations, ${messageDocs.length} messages`
      );
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      firestoreReady = false;
      console.error('[storage] Firestore startup load failed, falling back to local cache:', lastError);
      try {
        if (fs.existsSync(storePath)) {
          const raw = JSON.parse(fs.readFileSync(storePath, 'utf8'));
          Object.assign(store, emptyStore(), raw);
        }
      } catch {
        // start empty
      }
    }
  }

  function persistSoon(store = activeStoreRef) {
    if (!store) return;
    if (persistTimer) return;
    persistTimer = setTimeout(() => {
      persistTimer = null;
      writeLocalFile(store);
      if (useFirestore) {
        void flushFirestore(store);
      }
    }, useFirestore ? 120 : 80);
  }

  async function flushNow(store = activeStoreRef) {
    if (persistTimer) {
      clearTimeout(persistTimer);
      persistTimer = null;
    }
    if (!store) return;
    writeLocalFile(store);
    if (useFirestore) {
      await flushFirestore(store);
    }
  }

  async function saveMedia(convId, mediaId, mediaObj) {
    ensureDataDirs();
    const safeName = `${convId}__${mediaId}.json`;
    const filePath = path.join(mediaDir, safeName);
    if (!filePath.startsWith(mediaDir)) {
      throw new Error('无效的附件路径');
    }
    fs.writeFileSync(filePath, JSON.stringify(mediaObj));

    if (!useFirestore) return;

    const baseId = encodeDocId(`${convId}__media__${mediaId}`);
    const dataUrl = String(mediaObj.dataUrl || '');
    const writes = [];

    if (dataUrl.length <= MEDIA_CHUNK_SIZE) {
      writes.push({
        update: {
          name: `${docRoot}/${MEDIA_COLLECTION}/${baseId}`,
          fields: {
            payload: { stringValue: JSON.stringify(mediaObj) },
            chunkCount: { integerValue: '0' },
          },
        },
      });
    } else {
      const metaOnly = { ...mediaObj, dataUrl: '' };
      const chunkCount = Math.ceil(dataUrl.length / MEDIA_CHUNK_SIZE);
      writes.push({
        update: {
          name: `${docRoot}/${MEDIA_COLLECTION}/${baseId}`,
          fields: {
            payload: { stringValue: JSON.stringify(metaOnly) },
            chunkCount: { integerValue: String(chunkCount) },
          },
        },
      });
      for (let idx = 0; idx < chunkCount; idx++) {
        const part = dataUrl.slice(idx * MEDIA_CHUNK_SIZE, (idx + 1) * MEDIA_CHUNK_SIZE);
        writes.push({
          update: {
            name: `${docRoot}/${MEDIA_CHUNKS_COLLECTION}/${baseId}__c${idx}`,
            fields: {
              part: { stringValue: part },
            },
          },
        });
      }
    }

    await commitWrites(writes);
  }

  async function loadMedia(convId, mediaId) {
    const safeName = `${convId}__${mediaId}.json`;
    const filePath = path.join(mediaDir, safeName);
    if (!filePath.startsWith(mediaDir)) return null;
    if (fs.existsSync(filePath)) {
      try {
        return JSON.parse(fs.readFileSync(filePath, 'utf8'));
      } catch {
        // fall through to Firestore
      }
    }

    if (!useFirestore) return null;

    const baseId = encodeDocId(`${convId}__media__${mediaId}`);
    const doc = await getDoc(`${MEDIA_COLLECTION}/${baseId}`);
    if (!doc) return null;
    const payload = doc.fields?.payload?.stringValue;
    if (typeof payload !== 'string') return null;

    const mediaObj = JSON.parse(payload);
    const chunkCount = Number(doc.fields?.chunkCount?.integerValue || 0);
    if (chunkCount > 0) {
      const parts = await Promise.all(
        Array.from({ length: chunkCount }, (_, idx) =>
          getDoc(`${MEDIA_CHUNKS_COLLECTION}/${baseId}__c${idx}`)
        )
      );
      if (parts.some((p) => !p)) return null;
      mediaObj.dataUrl = parts.map((p) => p.fields?.part?.stringValue || '').join('');
    }

    try {
      ensureDataDirs();
      fs.writeFileSync(filePath, JSON.stringify(mediaObj));
    } catch {
      // cache warm optional
    }
    return mediaObj;
  }

  function statusInfo() {
    return {
      storage: useFirestore ? 'firestore' : 'file',
      ...(useFirestore
        ? {
            firestoreDatabase: databaseId,
            firestoreReady,
            ...(lastError ? { firestoreError: lastError } : {}),
          }
        : {}),
    };
  }

  return {
    mode: useFirestore ? 'firestore' : 'file',
    ensureDataDirs,
    loadInto,
    persistSoon,
    flushNow,
    saveMedia,
    loadMedia,
    statusInfo,
  };
}
