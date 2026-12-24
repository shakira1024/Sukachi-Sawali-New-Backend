const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { imageSize: importedImageSize } = require('image-size');

const imageSize = importedImageSize || require('image-size');
const imageMimeTypes = new Map([
  ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg'], ['.png', 'image/png'],
  ['.webp', 'image/webp'], ['.heic', 'image/heic'],
]);

function normalizeRelativePath(value) {
  return String(value || '').replace(/\\/g, '/').replace(/^\/+/, '').normalize('NFKC')
    .replace(/[\u202f\u00a0?]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
}

function safeRelativePath(value) {
  const relative = String(value || '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (!relative || relative.includes('..') || path.isAbsolute(relative)) return null;
  return relative;
}

function publicUrl(env, storagePath) {
  return `${env.media.publicBaseUrl}/${storagePath.split(path.sep).join('/')}`;
}

function checksum(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('error', reject).on('data', (chunk) => hash.update(chunk)).on('end', () => resolve(hash.digest('hex')));
  });
}

function dimensions(filePath, mimeType) {
  if (!mimeType.startsWith('image/')) return { width: null, height: null };
  try {
    const result = imageSize(fs.readFileSync(filePath));
    return { width: result.width || null, height: result.height || null };
  } catch {
    return { width: null, height: null };
  }
}

module.exports = { checksum, dimensions, imageMimeTypes, normalizeRelativePath, publicUrl, safeRelativePath };
