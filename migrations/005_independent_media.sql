-- 005_independent_media.sql
-- Application-owned media registry. This migration deliberately does not copy,
-- move, delete, or modify WordPress media records or files.

CREATE TABLE IF NOT EXISTS cms_media_assets (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  legacy_wp_attachment_id BIGINT UNSIGNED NULL,
  source_relative_path VARCHAR(1024) NULL,
  storage_path VARCHAR(1024) NOT NULL,
  original_filename VARCHAR(512) NOT NULL,
  filename VARCHAR(512) NOT NULL,
  title VARCHAR(255) NOT NULL,
  alt_text LONGTEXT NULL,
  caption LONGTEXT NULL,
  mime_type VARCHAR(127) NOT NULL,
  file_extension VARCHAR(16) NOT NULL,
  file_size BIGINT UNSIGNED NOT NULL,
  width INT UNSIGNED NULL,
  height INT UNSIGNED NULL,
  checksum_sha256 CHAR(64) NULL,
  is_public TINYINT(1) NOT NULL DEFAULT 1,
  is_trashed TINYINT(1) NOT NULL DEFAULT 0,
  trashed_at DATETIME NULL,
  created_by BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_media_storage_path (storage_path),
  UNIQUE KEY uq_media_legacy_attachment (legacy_wp_attachment_id),
  KEY idx_media_public_trash (is_public, is_trashed),
  KEY idx_media_mime_type (mime_type),
  KEY idx_media_created_at (created_at),
  KEY idx_media_checksum (checksum_sha256)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS cms_media_variants (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  media_asset_id BIGINT UNSIGNED NOT NULL,
  variant_key VARCHAR(64) NOT NULL,
  storage_path VARCHAR(1024) NOT NULL,
  mime_type VARCHAR(127) NOT NULL,
  file_size BIGINT UNSIGNED NOT NULL,
  width INT UNSIGNED NULL,
  height INT UNSIGNED NULL,
  checksum_sha256 CHAR(64) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_media_variant_key (media_asset_id, variant_key),
  UNIQUE KEY uq_media_variant_path (storage_path),
  KEY idx_media_variants_asset (media_asset_id),
  CONSTRAINT fk_media_variants_asset
    FOREIGN KEY (media_asset_id) REFERENCES cms_media_assets(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS cms_migration_sources (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  source_system VARCHAR(64) NOT NULL,
  source_entity_type VARCHAR(64) NOT NULL,
  source_entity_id VARCHAR(255) NOT NULL,
  source_relative_path VARCHAR(1024) NULL,
  source_checksum_sha256 CHAR(64) NULL,
  target_table_name VARCHAR(64) NOT NULL,
  target_record_id BIGINT UNSIGNED NOT NULL,
  metadata JSON NULL,
  source_updated_at DATETIME NULL,
  migrated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_migration_source_entity (source_system, source_entity_type, source_entity_id),
  KEY idx_migration_target (target_table_name, target_record_id),
  KEY idx_migration_source_path (source_relative_path(255))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
