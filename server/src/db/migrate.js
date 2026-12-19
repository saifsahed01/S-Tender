import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRawConnection } from '../config/db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function addColumnIfMissing(conn, tableName, colName, alterSql) {
  const [rows] = await conn.query(`SHOW COLUMNS FROM \`${tableName}\` LIKE ?`, [colName]);
  if (rows.length === 0) {
    await conn.query(alterSql);
  }
}

export async function runMigrations() {
  const dbName = process.env.DB_NAME || 'tenderflow_db';
  const schemaPath = path.join(__dirname, 'schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');

  const conn = await createRawConnection(false);
  try {
    await conn.query(
      `CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );
    await conn.query(`USE \`${dbName}\``);

    const cleanedSql = schemaSql
      .split(/\r?\n/)
      .filter((line) => !line.trim().startsWith('--'))
      .join('\n');

    const statements = cleanedSql
      .split(/;\s*\r?\n|;\s*$/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    for (const stmt of statements) {
      await conn.query(stmt);
    }

    await addColumnIfMissing(
      conn,
      'products',
      'max_stock_threshold',
      `ALTER TABLE products ADD COLUMN max_stock_threshold INT NOT NULL DEFAULT 40 AFTER min_stock_threshold`
    );
    await addColumnIfMissing(
      conn,
      'products',
      'reserved_stock',
      `ALTER TABLE products ADD COLUMN reserved_stock INT NOT NULL DEFAULT 0 AFTER stock_on_hand`
    );
    await addColumnIfMissing(
      conn,
      'products',
      'defective_stock',
      `ALTER TABLE products ADD COLUMN defective_stock INT NOT NULL DEFAULT 0 AFTER reserved_stock`
    );
    await addColumnIfMissing(
      conn,
      'products',
      'wac_cost',
      `ALTER TABLE products ADD COLUMN wac_cost DECIMAL(14,2) NOT NULL DEFAULT 0.00 AFTER cost_price`
    );
    await addColumnIfMissing(
      conn,
      'products',
      'hsn_sac_code',
      `ALTER TABLE products ADD COLUMN hsn_sac_code VARCHAR(20) NOT NULL DEFAULT '8517' AFTER wac_cost`
    );

    await conn.query(`UPDATE products SET wac_cost = cost_price WHERE wac_cost = 0 AND cost_price > 0`);
    await conn.query(`ALTER TABLE document_sequences MODIFY COLUMN doc_type VARCHAR(30) NOT NULL`);

    console.log(`✅ Database "${dbName}" migrated (${statements.length} statements + Sprint 2/3 upgrades).`);
  } finally {
    await conn.end();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  runMigrations()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('❌ Migration failed:', err);
      process.exit(1);
    });
}
