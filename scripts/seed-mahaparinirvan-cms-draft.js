require('dotenv').config();

const pages = require('../src/models/pageManagement.model');
const sections = require('../src/models/pageSections.model');
const { pool } = require('../src/config/database');

const slug = 'mahaparinirvan-diwas-event';
const widget = (heading, description) => ({ widgets: [{ type: 'text', content: { heading, description } }] });

(async () => {
  const [existing] = await pool.execute('SELECT id FROM admin_page_documents WHERE slug=? AND is_trashed=0', [slug]);
  if (existing.length) { console.log(`CMS draft already exists: ${existing[0].id}`); return; }
  const document = await pages.create({ title: 'Mahaparinirvan Diwas Event', slug, description: 'Mahaparinirvan Diwas observance by Sukachi Sawali Welfare Foundation.', seoTitle: 'Mahaparinirvan Diwas Event', metaDescription: 'A tribute to Dr. Babasaheb Ambedkar.' }, null);
  await sections.create(document.id, { sectionType: 'hero', content: widget('Mahaparinirvan Diwas', 'A solemn tribute to Bharat Ratna Dr. Babasaheb Ambedkar — a visionary who dedicated his life to equality, education and justice.'), style: {}, advanced: {} }, null);
  await sections.create(document.id, { sectionType: 'content', content: widget('A day of remembrance and resolve', 'Mahaparinirvan Diwas is observed in remembrance of Dr. B. R. Ambedkar and his lifelong struggle for human rights, social justice and constitutional values.'), style: {}, advanced: {} }, null);
  await sections.create(document.id, { sectionType: 'content', content: widget('His ideals guide our work', 'Equality. Education. Compassion. We renew our commitment to build an inclusive India where every child can learn, grow and thrive.'), style: {}, advanced: {} }, null);
  console.log(`Created CMS draft: ${document.id}`);
})().catch((error) => { console.error(error.message); process.exitCode = 1; }).finally(() => pool.end());
