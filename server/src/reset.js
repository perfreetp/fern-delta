// 重置 SQLite 数据库：删除数据文件，下次启动 server 时会重新播种。
import fs from 'node:fs';
import { DB_PATH, closeDb } from './db.js';

closeDb();
for (const f of [DB_PATH, `${DB_PATH}-wal`, `${DB_PATH}-shm`]) {
  try {
    fs.rmSync(f, { force: true });
    console.log('已删除', f);
  } catch (e) {
    console.warn('删除失败', f, e.message);
  }
}
console.log('数据库已重置，运行 `npm start` 将重新生成演示数据。');
