require('dotenv').config();
const mysql = require('mysql2/promise');

const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'saint_andre_school',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  decimalNumbers: true,
  dateStrings: false,
  charset: 'utf8mb4',
  allowPublicKeyRetrieval: process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL === 'true',
});

/**
 * Execute a parameterized SQL query.
 * @param {string} sql
 * @param {Array|Object} params
 * @returns {Promise<[Array, Array]>}
 */
async function query(sql, params = []) {
  return pool.query(sql, params);
}

async function getConnection() {
  return pool.getConnection();
}

async function testConnection() {
  const [rows] = await pool.query('SELECT DATABASE() AS db, VERSION() AS version, NOW() AS now');
  return rows[0];
}

module.exports = { pool, query, getConnection, testConnection };
