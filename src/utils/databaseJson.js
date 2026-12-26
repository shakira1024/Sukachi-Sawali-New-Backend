'use strict';

// mysql2 can return JSON columns as text, Buffer, or already-decoded values.
// Do not include database content in errors or silently replace corrupt JSON.
function parseDatabaseJson(value, options = {}) {
  const { field = 'database JSON', expected, required = false, fallback = null } = options;
  if (value == null) {
    if (required) throw invalid(field);
    return fallback;
  }
  let result = value;
  if (Buffer.isBuffer(result)) {
    try { result = new TextDecoder('utf-8', { fatal: true }).decode(result); } catch { throw invalid(field); }
  }
  if (typeof result === 'string') {
    try { result = JSON.parse(result); } catch { throw invalid(field); }
  }
  if (result === null && required) throw invalid(field);
  if (expected === 'object' && (!result || typeof result !== 'object' || Array.isArray(result))) throw invalid(field);
  if (expected === 'array' && !Array.isArray(result)) throw invalid(field);
  if (result !== null && !['object', 'string', 'number', 'boolean'].includes(typeof result)) throw invalid(field);
  return result;
}

function invalid(field) {
  const error = new Error(`Invalid ${field}.`);
  error.code = 'INVALID_DATABASE_JSON';
  return error;
}

const parseSnapshot = (value, field = 'published snapshot') => parseDatabaseJson(value, { field, expected: 'object', required: true });
module.exports = { parseDatabaseJson, parseSnapshot };
