-- PHASE 5A DESIGN ONLY. DO NOT EXECUTE.
--
-- Recommended storage deliberately requires no schema change:
-- admin_page_sections.advanced.cmsSemantic is a versioned JSON object.
-- Existing draft/published revision snapshots already preserve `advanced`.
--
-- A separately approved executor must run only after a verified backup, lock
-- the target document/sections, save a pre-migration DRAFT revision, validate
-- versions/media/hierarchy, and apply parameterized JSON_SET updates to draft
-- rows. It must never update admin_page_revisions historical snapshots.

-- Read-only preflight shape. It is intentionally the only statement here.
SELECT id, document_id, section_order, version,
       JSON_EXTRACT(advanced, '$.cmsSemantic') AS existing_semantic_metadata
FROM admin_page_sections
WHERE document_id = 63
ORDER BY section_order;

-- Future executor shape (intentionally commented out):
-- UPDATE admin_page_sections
-- SET advanced = JSON_SET(COALESCE(advanced, JSON_OBJECT()), '$.cmsSemantic', CAST(? AS JSON)),
--     version = version + 1,
--     updated_by = ?
-- WHERE id = ? AND document_id = ? AND version = ?;
