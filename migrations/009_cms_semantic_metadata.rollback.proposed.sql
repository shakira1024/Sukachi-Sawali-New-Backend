-- PHASE 5A DESIGN ONLY. DO NOT EXECUTE.
--
-- Rollback applies only to the draft metadata introduced by an approved
-- Phase 5B executor. It never changes immutable published revisions.
-- The executor must restore the recorded pre-migration draft revision rather
-- than delete arbitrary JSON paths. This preserves unrelated Advanced values.

-- Read-only rollback preflight:
SELECT id, document_id, version,
       JSON_EXTRACT(advanced, '$.cmsSemantic.schemaVersion') AS semantic_version
FROM admin_page_sections
WHERE document_id = 63
ORDER BY section_order;
