-- Application-owned metadata only. No WordPress table is modified.
ALTER TABLE admin_page_documents
  ADD COLUMN description LONGTEXT NULL AFTER slug,
  ADD COLUMN featured_media_id BIGINT UNSIGNED NULL AFTER description,
  ADD COLUMN is_trashed TINYINT(1) NOT NULL DEFAULT 0 AFTER status,
  ADD COLUMN trashed_at DATETIME NULL AFTER is_trashed,
  ADD COLUMN trashed_by BIGINT UNSIGNED NULL AFTER trashed_at,
  ADD COLUMN published_at DATETIME NULL AFTER updated_at,
  ADD COLUMN published_by BIGINT UNSIGNED NULL AFTER published_at,
  ADD COLUMN active_slug VARCHAR(255)
    GENERATED ALWAYS AS (CASE WHEN is_trashed = 0 THEN slug ELSE NULL END) STORED,
  ADD UNIQUE KEY uq_page_document_active_slug (active_slug),
  ADD KEY idx_page_documents_trash (is_trashed),
  ADD KEY idx_page_documents_featured_media (featured_media_id);
