const { pool } = require('../config/database');

// The existing donations table has no payment-status column. Recorded totals
// must therefore never be represented as verified successful-payment totals.
const DONATION_VERIFICATION_UNAVAILABLE = 'unavailable';

const getStats = async () => {
  const [[documents], [media], [galleries], [donations], [enquiries]] = await Promise.all([
    pool.query(`SELECT
      SUM(document_type = 'page' AND is_trashed = 0) AS totalPages,
      SUM(document_type = 'page' AND status = 'published' AND is_trashed = 0) AS publishedPages,
      SUM(document_type = 'page' AND status = 'draft' AND is_trashed = 0) AS draftPages,
      SUM(document_type = 'programme' AND is_trashed = 0) AS totalProgrammes,
      SUM(document_type = 'programme' AND status = 'published' AND is_trashed = 0) AS publishedProgrammes,
      SUM(document_type = 'programme' AND status = 'draft' AND is_trashed = 0) AS draftProgrammes
      FROM admin_page_documents`),
    pool.query('SELECT COUNT(*) AS totalMediaAssets FROM cms_media_assets WHERE is_trashed = 0'),
    pool.query(`SELECT COUNT(*) AS totalGalleryCollections,
      SUM(status = 'published') AS publishedGalleryCollections,
      SUM(status = 'draft') AS draftGalleryCollections
      FROM cms_gallery_collections WHERE is_trashed = 0`),
    pool.query('SELECT COUNT(*) AS donationRecords, COALESCE(SUM(amount), 0) AS recordedDonationAmount FROM donations'),
    pool.query('SELECT COUNT(*) AS totalContactEnquiries FROM contact_enquiries'),
  ]);

  return {
    ...documents[0],
    ...media[0],
    ...galleries[0],
    ...donations[0],
    ...enquiries[0],
    successfulDonationRecords: null,
    successfulDonationAmount: null,
    donationVerificationStatus: DONATION_VERIFICATION_UNAVAILABLE,
  };
};

const getRecentDonations = async (limit) => {
  const [rows] = await pool.execute(
    'SELECT id, amount, receipt_no AS receiptNumber, created_at AS createdAt FROM donations ORDER BY created_at DESC, id DESC LIMIT ?',
    [limit]
  );
  return rows;
};

const getMonthlyDonations = async () => {
  const [rows] = await pool.query(`SELECT DATE_FORMAT(created_at, '%Y-%m') AS month,
    COUNT(*) AS donationCount, COALESCE(SUM(amount), 0) AS recordedAmount
    FROM donations GROUP BY DATE_FORMAT(created_at, '%Y-%m') ORDER BY month DESC LIMIT 12`);
  return rows.reverse();
};

const getRecentContent = async (limit) => {
  const [rows] = await pool.execute(`
    SELECT id, type, title, slug, activityType, activityAt, publishedAt, modifiedAt
    FROM (
      SELECT d.id, 'document' AS type,
        CONVERT(d.title USING utf8mb4) COLLATE utf8mb4_unicode_ci AS title,
        CONVERT(d.slug USING utf8mb4) COLLATE utf8mb4_unicode_ci AS slug,
        'Document updated' COLLATE utf8mb4_unicode_ci AS activityType, d.updated_at AS activityAt,
        d.published_at AS publishedAt, d.updated_at AS modifiedAt
      FROM admin_page_documents d
      WHERE d.is_trashed = 0
      UNION ALL
      SELECT r.id, 'page-revision' AS type,
        CONVERT(d.title USING utf8mb4) COLLATE utf8mb4_unicode_ci AS title,
        CONVERT(d.slug USING utf8mb4) COLLATE utf8mb4_unicode_ci AS slug,
        CASE r.revision_type WHEN 'published' THEN 'Published snapshot created' ELSE 'Draft snapshot saved' END AS activityType,
        r.created_at AS activityAt, d.published_at AS publishedAt, d.updated_at AS modifiedAt
      FROM admin_page_revisions r
      INNER JOIN admin_page_documents d ON d.id = r.document_id
      WHERE d.is_trashed = 0
      UNION ALL
      SELECT g.id, 'gallery' AS type,
        CONVERT(g.title USING utf8mb4) COLLATE utf8mb4_unicode_ci AS title,
        CONVERT(g.slug USING utf8mb4) COLLATE utf8mb4_unicode_ci AS slug,
        'Gallery collection updated' AS activityType, g.updated_at AS activityAt,
        g.published_at AS publishedAt, g.updated_at AS modifiedAt
      FROM cms_gallery_collections g
      WHERE g.is_trashed = 0
      UNION ALL
      SELECT r.id, 'gallery-revision' AS type,
        CONVERT(g.title USING utf8mb4) COLLATE utf8mb4_unicode_ci AS title,
        CONVERT(g.slug USING utf8mb4) COLLATE utf8mb4_unicode_ci AS slug,
        CASE r.revision_type WHEN 'published' THEN 'Gallery published snapshot created' ELSE 'Gallery draft snapshot saved' END AS activityType,
        r.created_at AS activityAt, g.published_at AS publishedAt, g.updated_at AS modifiedAt
      FROM cms_gallery_collection_revisions r
      INNER JOIN cms_gallery_collections g ON g.id = r.collection_id
      WHERE g.is_trashed = 0
    ) AS native_activity
    ORDER BY activityAt DESC, id DESC
    LIMIT ?`, [limit]);
  return rows;
};

module.exports = { getStats, getRecentDonations, getMonthlyDonations, getRecentContent };
