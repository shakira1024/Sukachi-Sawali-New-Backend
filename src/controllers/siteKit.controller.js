const getStatus = (req, res) => {
  const configured = Boolean(process.env.GOOGLE_OAUTH_CLIENT_ID && process.env.GOOGLE_OAUTH_CLIENT_SECRET);
  res.status(200).json({ success: true, data: { configured, connected: false, services: [
    { name: 'Google Analytics', status: 'disconnected', description: 'Read-only traffic and engagement reporting.' },
    { name: 'Search Console', status: 'disconnected', description: 'Read-only search performance reporting.' },
    { name: 'PageSpeed Insights', status: 'configuration-required', description: 'Public performance reporting through Google APIs.' },
  ] } });
};
module.exports = { getStatus };
