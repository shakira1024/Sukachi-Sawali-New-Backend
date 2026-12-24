const { getPublishedPageBySlug, getPublishedPostsByType } = require('../models/wordpressPost.model');

const getPublishedPages = () => getPublishedPostsByType('page');
const getPublishedPage = (slug) => getPublishedPageBySlug(slug);

module.exports = { getPublishedPage, getPublishedPages };
