import './environment.js'
import mysql from 'mysql2/promise'

export const databaseConfig = {
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  database: process.env.DB_NAME || 'salud_financiera',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || 'admin',
}

export const pool = mysql.createPool({
  ...databaseConfig,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  charset: 'utf8mb4',
})
