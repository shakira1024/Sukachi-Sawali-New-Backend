const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const env = require('./config/env');
const healthRoutes = require('./routes/health.routes');
const pageRoutes = require('./routes/page.routes');
const programmeRoutes = require('./routes/programme.routes');
const programmeManagementRoutes = require('./routes/programmeManagement.routes');
const galleryManagementRoutes = require('./routes/galleryManagement.routes');
const publicGalleryRoutes = require('./routes/publicGallery.routes');
const adminAuthRoutes = require('./routes/adminAuth.routes');
const adminDashboardRoutes = require('./routes/adminDashboard.routes');
const siteKitRoutes = require('./routes/siteKit.routes');
const contentAdminRoutes = require('./routes/contentAdmin.routes');
const pageSectionsRoutes = require('./routes/pageSections.routes');
const sectionTemplatesRoutes = require('./routes/sectionTemplates.routes');
const pageRevisionsRoutes = require('./routes/pageRevisions.routes');
const pagePublishingRoutes = require('./routes/pagePublishing.routes');
const pageManagementRoutes = require('./routes/pageManagement.routes');
const mediaRoutes = require('./routes/media.routes');
const publicMediaRoutes = require('./routes/publicMedia.routes');
const ourTeamRoutes = require('./routes/ourTeam.routes');
const donationReceiptRoutes = require('./routes/donationReceipt.routes');
const donationRecordsRoutes = require('./routes/donationRecords.routes');
const contactEnquiriesRoutes = require('./routes/contactEnquiries.routes');
const notFound = require('./middleware/notFound');
const errorHandler = require('./middleware/errorHandler');
const ApiError = require('./utils/ApiError');

const app = express();

app.use(helmet());
app.use(cors({
  origin(origin, callback) {
    if (!origin || env.corsOrigins.includes(origin)) {
      return callback(null, true);
    }
    return callback(new ApiError(403, 'Origin not allowed'));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'OPTIONS'],
}));
app.use(express.json({ limit: '1mb' }));

app.use('/api/health', healthRoutes);
app.use('/api/pages', pageRoutes);
app.use('/api', ourTeamRoutes);
app.use('/api/programmes', programmeRoutes);
app.use('/api/gallery', publicGalleryRoutes);
app.use('/api/donations', donationReceiptRoutes);
app.use('/api', contactEnquiriesRoutes);
app.use('/api/admin/auth', adminAuthRoutes);
// Mount the specific public login route before the broad /api/admin router.
// The latter applies Admin authentication to all of its requests.
app.use('/api/admin', galleryManagementRoutes);
app.use('/api/admin', donationRecordsRoutes);
app.use('/api/admin', programmeManagementRoutes);
app.use('/api/admin/dashboard', adminDashboardRoutes);
app.use('/api/admin/site-kit', siteKitRoutes);
app.use('/api/admin', mediaRoutes);
app.use('/api/admin', contentAdminRoutes);
app.use('/api/admin', pageSectionsRoutes);
app.use('/api/admin', sectionTemplatesRoutes);
app.use('/api/admin', pageRevisionsRoutes);
app.use('/api/admin', pagePublishingRoutes);
app.use('/api/admin', pageManagementRoutes);
app.use('/uploads', publicMediaRoutes);

app.use(notFound);
app.use(errorHandler);

module.exports = app;
