const { getPublishedPostsByType } = require('../models/wordpressPost.model');

const getPublishedProgrammes = () => getPublishedPostsByType('awaiken-programmes');

module.exports = { getPublishedProgrammes };
