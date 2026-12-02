/**
 * IndexedDB 持久层。
 * - store "rows"   : 每行一条记录（keyPath id），支持 10 万行批量/增量写入
 * - store "meta"   : 键值元数据（列配置、版本、角色偏好等）
 * 所有数据仅存浏览器本地，不发起任何网络请求。
 */

const DB_NAME = 'slice-ledger-db';
const DB_VERSION = 1;
const ROWS_STORE = 'rows';
const META_STORE = 'meta';

let dbPromise = null;

export function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('当前环境不支持 IndexedDB'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(ROWS_STORE)) {
        const s = db.createObjectStore(ROWS_STORE, { keyPath: 'id' });
        s.createIndex('slideNo', 'slideNo', { unique: false });
      }
      if (!db.objectStoreNames.contains(META_STORE)) {
        db.createObjectStore(META_STORE, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('打开 IndexedDB 失败'));
  });
  return dbPromise;
}

function tx(db, storeName, mode) {
  return db.transaction(storeName, mode).objectStore(storeName);
}

function reqAsPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** 读取全部行（10 万行一次性游标收集；数据量约几十 MB，可接受） */
export async function getAllRows() {
  const db = await openDB();
  const store = tx(db, ROWS_STORE, 'readonly');
  return await reqAsPromise(store.getAll());
}

export async function countRows() {
  const db = await openDB();
  const store = tx(db, ROWS_STORE, 'readonly');
  return await reqAsPromise(store.count());
}

/** 批量写入/覆盖行（单事务，分块由调用方控制） */
export async function putRows(rows) {
  if (!rows.length) return;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const t = db.transaction(ROWS_STORE, 'readwrite');
    const store = t.objectStore(ROWS_STORE);
    for (const row of rows) store.put(row);
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('写入事务中止'));
  });
}

export async function putRow(row) {
  return putRows([row]);
}

export async function deleteRow(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const t = db.transaction(ROWS_STORE, 'readwrite');
    t.objectStore(ROWS_STORE).delete(id);
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
}

export async function clearRows() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const t = db.transaction(ROWS_STORE, 'readwrite');
    t.objectStore(ROWS_STORE).clear();
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
}

export async function getMeta(key, fallback = null) {
  const db = await openDB();
  const store = tx(db, META_STORE, 'readonly');
  const rec = await reqAsPromise(store.get(key));
  return rec ? rec.value : fallback;
}

export async function setMeta(key, value) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const t = db.transaction(META_STORE, 'readwrite');
    t.objectStore(META_STORE).put({ key, value });
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
}

/** 导出整个数据库为可序列化对象 */
export async function exportAll() {
  const [rows, columns, role] = await Promise.all([
    getAllRows(),
    getMeta('columns', null),
    getMeta('role', null)
  ]);
  return {
    app: 'pathology-slice-ledger',
    version: 1,
    exportedAt: new Date().toISOString(),
    columns: columns || null,
    role: role || null,
    rows
  };
}

/** 用导入的数据整体替换 */
export async function importAll(data) {
  if (!data || !Array.isArray(data.rows)) throw new Error('导入文件缺少 rows 数组');
  await clearRows();
  // 分块写入，避免单个事务过大
  const CHUNK = 2000;
  for (let i = 0; i < data.rows.length; i += CHUNK) {
    await putRows(data.rows.slice(i, i + CHUNK));
  }
  if (data.columns) await setMeta('columns', data.columns);
  if (data.role) await setMeta('role', data.role);
  return data.rows.length;
}
