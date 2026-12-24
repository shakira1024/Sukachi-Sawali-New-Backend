ALTER TABLE admin_page_documents
  ADD COLUMN seo_title VARCHAR(255) NULL AFTER description,
  ADD COLUMN meta_description TEXT NULL AFTER seo_title;

UPDATE admin_page_documents AS document
LEFT JOIN wp_postmeta AS seo_title
  ON seo_title.post_id = document.legacy_wp_page_id
  AND seo_title.meta_key = '_yoast_wpseo_title'
LEFT JOIN wp_postmeta AS meta_description
  ON meta_description.post_id = document.legacy_wp_page_id
  AND meta_description.meta_key = '_yoast_wpseo_metadesc'
SET document.seo_title = COALESCE(NULLIF(document.seo_title, ''), NULLIF(seo_title.meta_value, '')),
    document.meta_description = COALESCE(NULLIF(document.meta_description, ''), NULLIF(meta_description.meta_value, ''))
WHERE document.id = 6;
