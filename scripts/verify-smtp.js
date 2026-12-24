require('dotenv').config();
const { verifySmtp } = require('../src/services/contactEnquiries.service');

verifySmtp()
  .then((result) => {
    console.log(result.verified ? 'SMTP verification succeeded.' : 'SMTP is not configured.');
  })
  .catch((error) => {
    console.error('SMTP verification failed:', error.code || error.name);
    process.exitCode = 1;
  });
