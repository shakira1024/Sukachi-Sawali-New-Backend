-- 008_gallery_management_foundation.sql
-- Independent Gallery Collections foundation. This migration is additive and
-- idempotent: it creates only application-owned tables and performs no DML.
-- It never reads from or changes wp_* / eddn3yg_* tables or media files.

CREATE TABLE IF NOT EXISTS cms_gallery_collections (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  title VARCHAR(255) NOT NULL,
  slug VARCHAR(255) NOT NULL,
  description LONGTEXT NULL,
  cover_media_id BIGINT UNSIGNED NULL,
  collection_type ENUM('image','video','mixed') NOT NULL DEFAULT 'image',
  event_date DATE NULL,
  status ENUM('draft','published') NOT NULL DEFAULT 'draft',
  is_trashed TINYINT(1) NOT NULL DEFAULT 0,
  trashed_at DATETIME NULL,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  seo_title VARCHAR(255) NULL,
  meta_description TEXT NULL,
  created_by BIGINT UNSIGNED NULL,
  updated_by BIGINT UNSIGNED NULL,
  published_by BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  published_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_gallery_collections_slug (slug),
  KEY idx_gallery_collections_listing (is_trashed, status, collection_type, event_date, id),
  KEY idx_gallery_collections_cover_media (cover_media_id),
  KEY idx_gallery_collections_created_at (created_at),
  CONSTRAINT fk_gallery_collections_cover_media
    FOREIGN KEY (cover_media_id) REFERENCES cms_media_assets(id) ON DELETE SET NULL,
  CONSTRAINT fk_gallery_collections_created_by
    FOREIGN KEY (created_by) REFERENCES admin_users(id) ON DELETE SET NULL,
  CONSTRAINT fk_gallery_collections_updated_by
    FOREIGN KEY (updated_by) REFERENCES admin_users(id) ON DELETE SET NULL,
  CONSTRAINT fk_gallery_collections_published_by
    FOREIGN KEY (published_by) REFERENCES admin_users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS cms_gallery_collection_items (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  collection_id BIGINT UNSIGNED NOT NULL,
  item_type ENUM('image','video') NOT NULL DEFAULT 'image',
  media_asset_id BIGINT UNSIGNED NULL,
  provider ENUM('local','youtube','vimeo') NOT NULL DEFAULT 'local',
  external_url VARCHAR(2048) NULL,
  thumbnail_media_id BIGINT UNSIGNED NULL,
  title VARCHAR(255) NULL,
  caption LONGTEXT NULL,
  alt_text LONGTEXT NULL,
  display_order INT UNSIGNED NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  is_trashed TINYINT(1) NOT NULL DEFAULT 0,
  trashed_at DATETIME NULL,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  created_by BIGINT UNSIGNED NULL,
  updated_by BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_gallery_collection_item_order (collection_id, display_order),
  KEY idx_gallery_items_collection_state (collection_id, is_trashed, is_active, display_order, id),
  KEY idx_gallery_items_media_asset (media_asset_id),
  KEY idx_gallery_items_thumbnail_media (thumbnail_media_id),
  KEY idx_gallery_items_provider (provider, item_type),
  CONSTRAINT fk_gallery_items_collection
    FOREIGN KEY (collection_id) REFERENCES cms_gallery_collections(id) ON DELETE CASCADE,
  CONSTRAINT fk_gallery_items_media_asset
    FOREIGN KEY (media_asset_id) REFERENCES cms_media_assets(id) ON DELETE RESTRICT,
  CONSTRAINT fk_gallery_items_thumbnail_media
    FOREIGN KEY (thumbnail_media_id) REFERENCES cms_media_assets(id) ON DELETE SET NULL,
  CONSTRAINT fk_gallery_items_created_by
    FOREIGN KEY (created_by) REFERENCES admin_users(id) ON DELETE SET NULL,
  CONSTRAINT fk_gallery_items_updated_by
    FOREIGN KEY (updated_by) REFERENCES admin_users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS cms_gallery_collection_categories (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(255) NOT NULL,
  slug VARCHAR(255) NOT NULL,
  description TEXT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  is_trashed TINYINT(1) NOT NULL DEFAULT 0,
  trashed_at DATETIME NULL,
  created_by BIGINT UNSIGNED NULL,
  updated_by BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_gallery_categories_slug (slug),
  KEY idx_gallery_categories_listing (is_trashed, is_active, name),
  CONSTRAINT fk_gallery_categories_created_by
    FOREIGN KEY (created_by) REFERENCES admin_users(id) ON DELETE SET NULL,
  CONSTRAINT fk_gallery_categories_updated_by
    FOREIGN KEY (updated_by) REFERENCES admin_users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS cms_gallery_collection_category_map (
  collection_id BIGINT UNSIGNED NOT NULL,
  category_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (collection_id, category_id),
  KEY idx_gallery_category_map_category (category_id, collection_id),
  CONSTRAINT fk_gallery_category_map_collection
    FOREIGN KEY (collection_id) REFERENCES cms_gallery_collections(id) ON DELETE CASCADE,
  CONSTRAINT fk_gallery_category_map_category
    FOREIGN KEY (category_id) REFERENCES cms_gallery_collection_categories(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS cms_gallery_collection_revisions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  collection_id BIGINT UNSIGNED NOT NULL,
  revision_type ENUM('draft','published') NOT NULL DEFAULT 'draft',
  snapshot JSON NOT NULL,
  description VARCHAR(500) NULL,
  created_by BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_gallery_revisions_collection_created (collection_id, created_at),
  KEY idx_gallery_revisions_type (collection_id, revision_type, id),
  CONSTRAINT fk_gallery_revisions_collection
    FOREIGN KEY (collection_id) REFERENCES cms_gallery_collections(id) ON DELETE CASCADE,
  CONSTRAINT fk_gallery_revisions_created_by
    FOREIGN KEY (created_by) REFERENCES admin_users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
