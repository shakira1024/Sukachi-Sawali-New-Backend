const { pool } = require('../config/database');

const publicFields = 'id, username, email, display_name AS displayName, role, token_version AS tokenVersion, is_active AS isActive, created_at AS createdAt';

const findByEmail = async (email) => {
  const [rows] = await pool.execute(
    `SELECT ${publicFields}, password_hash AS passwordHash FROM admin_users WHERE email = ? LIMIT 1`,
    [email]
  );
  return rows[0] || null;
};

const findByLoginIdentifier = async (identifier) => {
  const [rows] = await pool.execute(
    `SELECT ${publicFields}, password_hash AS passwordHash
     FROM admin_users WHERE email = ? OR username = ? LIMIT 1`,
    [identifier, identifier]
  );
  return rows[0] || null;
};

const findById = async (id) => {
  const [rows] = await pool.execute(`SELECT ${publicFields} FROM admin_users WHERE id = ? LIMIT 1`, [id]);
  return rows[0] || null;
};

const updatePassword = (id, passwordHash) => pool.execute(
  'UPDATE admin_users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?',
  [passwordHash, id]
);

const incrementTokenVersion = (id) => pool.execute(
  'UPDATE admin_users SET token_version = token_version + 1 WHERE id = ?',
  [id]
);

const createAdmin = (email, displayName, passwordHash, role = 'admin') => pool.execute(
  'INSERT INTO admin_users (email, display_name, password_hash, role) VALUES (?, ?, ?, ?)',
  [email, displayName, passwordHash, role]
);

module.exports = { findByEmail, findByLoginIdentifier, findById, updatePassword, incrementTokenVersion, createAdmin };
