const nodemailer = require('nodemailer');
const dns = require('node:dns');
const net = require('node:net');

function isConfigured() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS && process.env.CONTACT_ENQUIRY_EMAIL);
}

function configureDnsForSmtp() {
  const raw = String(process.env.SMTP_DNS_SERVERS || '').trim();
  if (!raw) return;
  const servers = raw.split(',').map((server) => server.trim()).filter(Boolean);
  if (!servers.length || servers.some((server) => !net.isIP(server))) {
    throw new Error('SMTP_DNS_SERVERS must contain comma-separated IP addresses.');
  }
  dns.setServers(servers);
}

function createTransport() {
  configureDnsForSmtp();
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 465),
    secure: String(process.env.SMTP_SECURE || 'true') === 'true',
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
}

async function verifySmtp() {
  if (!isConfigured()) return { configured: false, verified: false };
  await createTransport().verify();
  return { configured: true, verified: true };
}

async function notify(enquiry) {
  if (!isConfigured()) return { sent: false, skipped: true };
  const transporter = createTransport();
  const text = `New Contact Us enquiry\n\nFirst name: ${enquiry.firstName}\nLast name: ${enquiry.lastName}\nEmail: ${enquiry.email}\nPhone: ${enquiry.phone}\n\nMessage:\n${enquiry.message || '(not provided)'}`;
  const result = await transporter.sendMail({
    from: `Sukachi Sawali Website <${process.env.SMTP_USER}>`, to: process.env.CONTACT_ENQUIRY_EMAIL,
    replyTo: enquiry.email, subject: `New website enquiry from ${enquiry.firstName} ${enquiry.lastName}`, text,
  });
  return { sent: true, messageId: result.messageId };
}

module.exports = { notify, verifySmtp };
