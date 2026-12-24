-- 008_gallery_management_foundation.rollback.sql
-- Safe rollback: drops only empty Gallery foundation tables. If Gallery data
-- exists, it stops before making changes; restore the pre-migration SQL backup
-- instead of discarding application-owned collections or revision history.

DROP PROCEDURE IF EXISTS rollback_gallery_management_foundation_008;
DELIMITER $$
CREATE PROCEDURE rollback_gallery_management_foundation_008()
BEGIN
  DECLARE gallery_data_exists BOOLEAN DEFAULT FALSE;

  SELECT (
    EXISTS(SELECT 1 FROM cms_gallery_collections LIMIT 1)
    OR EXISTS(SELECT 1 FROM cms_gallery_collection_items LIMIT 1)
    OR EXISTS(SELECT 1 FROM cms_gallery_collection_categories LIMIT 1)
    OR EXISTS(SELECT 1 FROM cms_gallery_collection_revisions LIMIT 1)
  ) INTO gallery_data_exists;

  IF gallery_data_exists THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Gallery rollback refused: Gallery data exists. Restore the pre-migration backup instead.';
  END IF;

  DROP TABLE IF EXISTS cms_gallery_collection_revisions;
  DROP TABLE IF EXISTS cms_gallery_collection_category_map;
  DROP TABLE IF EXISTS cms_gallery_collection_items;
  DROP TABLE IF EXISTS cms_gallery_collection_categories;
  DROP TABLE IF EXISTS cms_gallery_collections;
END$$
DELIMITER ;
CALL rollback_gallery_management_foundation_008();
DROP PROCEDURE rollback_gallery_management_foundation_008;
