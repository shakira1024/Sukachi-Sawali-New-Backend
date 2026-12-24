const dotenv = require('dotenv');
const path = require('path');

dotenv.config();

const required = ['DB_HOST', 'DB_PORT', 'DB_USER', 'DB_NAME'];

for (const key of required) {
  if (!process.env[key]) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
}

module.exports = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT) || 5000,
  db: {
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME,
    connectionLimit: Number(process.env.DB_CONNECTION_LIMIT) || 10,
  },
  corsOrigins: [
    process.env.FRONTEND_URL || 'http://localhost:3000',
    process.env.ADMIN_URL || 'http://localhost:3001',
  ],
  jwt: {
    secret: process.env.JWT_SECRET,
    expiresIn: process.env.JWT_EXPIRES_IN || '8h',
    issuer: process.env.JWT_ISSUER || 'sukachi-sawali-api',
    audience: process.env.JWT_AUDIENCE || 'sukachi-sawali-admin',
  },
  media: {
    storagePath: path.resolve(process.env.MEDIA_STORAGE_PATH || path.join(process.cwd(), 'uploads')),
    publicBaseUrl: (process.env.PUBLIC_MEDIA_BASE_URL || 'http://localhost:5000/uploads').replace(/\/$/, ''),
    maxUploadBytes: Number(process.env.MEDIA_MAX_UPLOAD_BYTES) || 10 * 1024 * 1024,
  },
};
