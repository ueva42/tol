import pkg from 'pg';
import dotenv from 'dotenv';
dotenv.config();
const { Pool } = pkg;

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL && process.env.DATABASE_URL.includes('amazonaws.com') ? { rejectUnauthorized:false } : undefined
});

export async function query(text, params) {
  const res = await pool.query(text, params);
  return res;
}
