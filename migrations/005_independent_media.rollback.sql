-- Rollback for 005_independent_media.sql.
-- Run only when the application-owned media registry and all dependent records
-- are known to be disposable. This does not touch Backend/uploads or WordPress.

DROP TABLE IF EXISTS cms_migration_sources;
DROP TABLE IF EXISTS cms_media_variants;
DROP TABLE IF EXISTS cms_media_assets;
