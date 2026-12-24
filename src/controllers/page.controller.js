const { getPublishedPage, getPublishedPages } = require('../services/page.service');

const getPages = async (req, res, next) => {
  try {
    const pages = await getPublishedPages();
    res.status(200).json({ success: true, count: pages.length, data: pages });
  } catch (error) {
    next(error);
  }
};

const getPageBySlug = async (req, res, next) => {
  try {
    const page = await getPublishedPage(req.params.slug);
    if (!page) {
      return res.status(404).json({ success: false, message: 'Published page not found.' });
    }

    return res.status(200).json({ success: true, data: page });
  } catch (error) {
    return next(error);
  }
};

module.exports = { getPageBySlug, getPages };
