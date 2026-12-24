const { pool } = require('../config/database');

const getPublishedPostsByType = async (postType) => {
  const [rows] = await pool.execute(
    `SELECT ID AS id, post_title AS title, post_name AS slug, post_content AS content,
            post_excerpt AS excerpt, post_date_gmt AS publishedAt,
            post_modified_gmt AS modifiedAt
     FROM wp_posts
     WHERE post_type = ?
       AND post_status = 'publish'
       AND post_password = ''
     ORDER BY post_date DESC, ID DESC`,
    [postType]
  );

  return rows;
};

const getPublishedPageBySlug = async (slug) => {
  const [rows] = await pool.execute(
    `SELECT ID AS id, post_title AS title, post_name AS slug, post_content AS content,
            post_excerpt AS excerpt, post_date_gmt AS publishedAt,
            post_modified_gmt AS modifiedAt
     FROM wp_posts
     WHERE post_type = 'page'
       AND post_name = ?
       AND post_status = 'publish'
       AND post_password = ''
     LIMIT 1`,
    [slug]
  );

  return rows[0] || null;
};

module.exports = { getPublishedPageBySlug, getPublishedPostsByType };
