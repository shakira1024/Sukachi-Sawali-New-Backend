-- Application-auth table only. WordPress tables are not modified.
ALTER TABLE admin_users
  ADD COLUMN IF NOT EXISTS username VARCHAR(60) NULL AFTER id;

CREATE UNIQUE INDEX IF NOT EXISTS uq_admin_users_username
  ON admin_users (username);
