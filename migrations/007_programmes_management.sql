-- Phase 1: application-owned Programme metadata. This migration never changes
-- wp_* tables and may be run repeatedly.
DROP PROCEDURE IF EXISTS migrate_programmes_management_007;
DELIMITER $$
CREATE PROCEDURE migrate_programmes_management_007()
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='admin_page_documents' AND COLUMN_NAME='document_type') THEN
    ALTER TABLE admin_page_documents ADD COLUMN document_type ENUM('page','programme') NOT NULL DEFAULT 'page' AFTER slug;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='admin_page_documents' AND COLUMN_NAME='show_in_programmes_navigation') THEN
    ALTER TABLE admin_page_documents ADD COLUMN show_in_programmes_navigation TINYINT(1) NOT NULL DEFAULT 0 AFTER document_type;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='admin_page_documents' AND COLUMN_NAME='navigation_label') THEN
    ALTER TABLE admin_page_documents ADD COLUMN navigation_label VARCHAR(255) NULL AFTER show_in_programmes_navigation;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='admin_page_documents' AND COLUMN_NAME='navigation_order') THEN
    ALTER TABLE admin_page_documents ADD COLUMN navigation_order INT UNSIGNED NOT NULL DEFAULT 0 AFTER navigation_label;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='admin_page_documents' AND INDEX_NAME='idx_programme_navigation') THEN
    ALTER TABLE admin_page_documents ADD KEY idx_programme_navigation (document_type,status,is_trashed,show_in_programmes_navigation,navigation_order,id);
  END IF;

  UPDATE admin_page_documents
  SET document_type='programme', show_in_programmes_navigation=1,
      navigation_label=CASE id
        WHEN 145 THEN 'Educational Support'
        WHEN 146 THEN 'Orphanage Support Program'
        WHEN 147 THEN 'Girl Child Education & Protection Program'
        WHEN 151 THEN 'Humanitarian Relief'
        WHEN 153 THEN 'Critical Medical Support'
      END,
      navigation_order=CASE id WHEN 145 THEN 1 WHEN 146 THEN 2 WHEN 147 THEN 3 WHEN 151 THEN 4 WHEN 153 THEN 5 END
  WHERE id IN (145,146,147,151,153);

  -- Clone only the current immutable published snapshot, adding metadata to it.
  -- No current draft sections or settings are read, published, or overwritten.
  INSERT INTO admin_page_revisions(document_id,revision_type,snapshot,created_by,created_at)
  SELECT d.id,'published',JSON_SET(r.snapshot,
      '$.description','Programmes navigation metadata initialization',
      '$.document.document_type','programme',
      '$.document.show_in_programmes_navigation',CAST(d.show_in_programmes_navigation AS UNSIGNED),
      '$.document.navigation_label',d.navigation_label,
      '$.document.navigation_order',d.navigation_order),NULL,NOW()
  FROM admin_page_documents d
  JOIN admin_page_revisions r ON r.id=(SELECT r2.id FROM admin_page_revisions r2 WHERE r2.document_id=d.id AND r2.revision_type='published' ORDER BY r2.id DESC LIMIT 1)
  WHERE d.id IN (145,146,147,151,153)
    AND JSON_EXTRACT(r.snapshot,'$.document.document_type') IS NULL;
END$$
DELIMITER ;
CALL migrate_programmes_management_007();
DROP PROCEDURE migrate_programmes_management_007;
