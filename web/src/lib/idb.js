// IndexedDB 封装：
//  outbox       —— 待同步操作队列（keyPath: opId），含状态/冲突快照/原始时间
//  contentCache —— 已访问讲解页内容缓存（keyPath: key = `${pointId}:${lang}`）
//  kv           —— 点位列表等键值缓存（keyPath: key）
const DB_NAME = 'museum-guide-db';
const DB_VERSION = 1;

let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('outbox')) {
        const store = db.createObjectStore('outbox', { keyPath: 'opId' });
        store.createIndex('status', 'status', { unique: false });
        store.createIndex('createdAt', 'createdAt', { unique: false });
        store.createIndex('pointLang', ['pointId', 'lang'], { unique: false });
      }
      if (!db.objectStoreNames.contains('contentCache')) {
        db.createObjectStore('contentCache', { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains('kv')) {
        db.createObjectStore('kv', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
  });
  return dbPromise;
}

function requestPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB request failed'));
  });
}

function store(mode, name) {
  return openDb().then((db) => db.transaction(name, mode).objectStore(name));
}

export async function idbGet(storeName, key) {
  const s = await store('readonly', storeName);
  return requestPromise(s.get(key));
}

export async function idbPut(storeName, record) {
  const s = await store('readwrite', storeName);
  return requestPromise(s.put(record));
}

export async function idbGetAll(storeName) {
  const s = await store('readonly', storeName);
  return requestPromise(s.getAll());
}

export async function idbDelete(storeName, key) {
  const s = await store('readwrite', storeName);
  return requestPromise(s.delete(key));
}

export async function idbClear(storeName) {
  const s = await store('readwrite', storeName);
  return requestPromise(s.clear());
}

export const STORES = { OUTBOX: 'outbox', CONTENT: 'contentCache', KV: 'kv' };
