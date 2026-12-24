const { getPublishedProgrammes } = require('../services/programme.service');

const getProgrammes = async (req, res, next) => {
  try {
    const programmes = await getPublishedProgrammes();
    res.status(200).json({ success: true, count: programmes.length, data: programmes });
  } catch (error) {
    next(error);
  }
};

module.exports = { getProgrammes };
