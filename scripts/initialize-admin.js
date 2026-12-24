const bcrypt = require('bcrypt');
const env = require('../src/config/env');
const { pool } = require('../src/config/database');
const { createAdmin, findByEmail } = require('../src/models/adminUser.model');
const { requireString, validateEmail, validatePassword } = require('../src/utils/validation');

const initialize = async () => {
  const email = validateEmail(process.env.ADMIN_EMAIL);
  const password = validatePassword(process.env.ADMIN_PASSWORD);
  const displayName = requireString(process.env.ADMIN_NAME, 'Admin name');
  const existing = await findByEmail(email);
  if (existing) {
    throw new Error('An application admin with this email already exists.');
  }
  await createAdmin(email, displayName, await bcrypt.hash(password, 12));
  console.log('Application admin initialized successfully.');
};

initialize()
  .catch((error) => { console.error(error.message); process.exitCode = 1; })
  .finally(() => pool.end());
