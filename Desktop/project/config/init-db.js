require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');

const DB_NAME = process.env.DB_NAME || 'saint_andre_school';
const RESET = process.argv.includes('--reset');

const connectionOptions = {
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  multipleStatements: true,
  allowPublicKeyRetrieval: process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL === 'true',
};

async function main() {
  let conn;
  try {
    conn = await mysql.createConnection(connectionOptions);
    await conn.query(
      `CREATE DATABASE IF NOT EXISTS \`${DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );
    await conn.query(`USE \`${DB_NAME}\``);

    if (RESET) {
      await conn.query('SET FOREIGN_KEY_CHECKS = 0');
      const [tables] = await conn.query(
        'SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = ?',
        [DB_NAME]
      );
      for (const { TABLE_NAME } of tables) {
        await conn.query(`DROP TABLE IF EXISTS \`${TABLE_NAME}\``);
      }
      await conn.query('SET FOREIGN_KEY_CHECKS = 1');
      console.log('Existing tables dropped.');
    }

    const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
    await conn.query(schema);

    // Ensure existing installations support the expanded role set
    await conn.query(`
      ALTER TABLE users MODIFY COLUMN role ENUM(
        'super_admin','school_admin','head_teacher','teacher','accountant',
        'student','parent','transport_manager','admin'
      ) NOT NULL
    `);

    const extension = fs.readFileSync(path.join(__dirname, 'smart_school_tables.sql'), 'utf8');
    await conn.query(extension);

    // Add exam_type column for existing installations (tests vs examinations)
    const [cols] = await conn.query(
      `SELECT COUNT(*) AS found FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'exams' AND COLUMN_NAME = 'exam_type'`
    );
    if (!cols[0].found) {
      await conn.query(
        `ALTER TABLE exams ADD COLUMN exam_type ENUM('Test','Examination') NOT NULL DEFAULT 'Examination' AFTER name`
      );
    }

    const [tables] = await conn.query(
      'SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME',
      [DB_NAME]
    );
    console.log(`Database "${DB_NAME}" ready. Tables (${tables.length}):`);
    console.log(tables.map((t) => '  - ' + t.TABLE_NAME).join('\n'));
  } catch (err) {
    console.error('Database initialization failed:', err.message);
    process.exitCode = 1;
  } finally {
    if (conn) await conn.end();
  }
}

main();
