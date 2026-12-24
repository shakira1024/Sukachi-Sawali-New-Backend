/* One-time completion of the approved Critical Medical Support draft migration. */
const { pool } = require('../src/config/database');
const revisions = require('../src/models/pageRevisions.model');

const DOCUMENT_ID = 153;
const HERO_MEDIA_ID = 67;
const QR_MEDIA_ID = 1784;

async function main() {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[document]] = await connection.execute(
      'SELECT id,status FROM admin_page_documents WHERE id=? FOR UPDATE',
      [DOCUMENT_ID],
    );
    if (!document || document.status !== 'draft') throw new Error('Critical Medical Support must remain an existing draft.');
    const [sections] = await connection.execute(
      'SELECT id,content FROM admin_page_sections WHERE document_id=? ORDER BY section_order FOR UPDATE',
      [DOCUMENT_ID],
    );
    if (!sections.length) throw new Error('Expected imported sections are missing.');

    const firstContent = JSON.parse(sections[0].content || '{}');
    const firstWidget = firstContent.widgets?.[0];
    const sidebarExists = sections.some((section) => {
      const content = JSON.parse(section.content || '{}');
      return content.widgets?.some((widget) => widget.advanced?.sourceWidgetId === '3e3b853');
    });
    const heroSet = Number(firstWidget?.content?.image?.mediaId) === HERO_MEDIA_ID;
    if (heroSet && sidebarExists) {
      await connection.commit();
      console.log('Critical Medical CMS completion already applied.');
      return;
    }

    await revisions.readSnapshot(connection, DOCUMENT_ID, null, 'Before completing Critical Medical independent CMS layout');
    if (!heroSet && firstWidget?.content) {
      firstWidget.content.image = {
        mediaId: HERO_MEDIA_ID,
        url: '/uploads/2025/05/critical-medical-support-banner.png',
        alt: 'Critical Medical Support Program',
        unresolved: false,
      };
      await connection.execute('UPDATE admin_page_sections SET content=?,version=version+1 WHERE id=?', [JSON.stringify(firstContent), sections[0].id]);
    }
    if (!sidebarExists) {
      const [[position]] = await connection.execute('SELECT COALESCE(MAX(section_order),0)+1 AS next_order FROM admin_page_sections WHERE document_id=?', [DOCUMENT_ID]);
      const content = {
        widgets: [{
          id: 'critical-medical-programmes-sidebar',
          source: 'cms-donation-card',
          type: 'donation-cta',
          content: {
            heading: '',
            description: '',
            image: { mediaId: QR_MEDIA_ID, url: '/uploads/2025/05/Qr-image.jpeg', alt: 'Sukachi Sawali Welfare Foundation donation QR code', unresolved: false },
            button: { label: '→ Donate Now', url: '/donate-to-sukachi-sawali-welfare-foundation/' },
            items: [],
          },
          style: { layout: 'programme-sidebar' },
          advanced: { importSource: 'wordpress-sidebar-equivalent', sourceWidgetId: '3e3b853' },
        }],
        importSource: 'independent-cms-sidebar-equivalent',
      };
      await connection.execute(
        'INSERT INTO admin_page_sections(document_id,section_type,section_order,is_active,content,style,advanced) VALUES(?,?,?,1,?,?,?)',
        [DOCUMENT_ID, 'donation-cta', position.next_order, JSON.stringify(content), JSON.stringify({ layout: 'programme-sidebar' }), JSON.stringify({ importDraft: true, sourceWidgetId: '3e3b853' })],
      );
    }
    await connection.execute('UPDATE admin_page_documents SET version=version+1 WHERE id=?', [DOCUMENT_ID]);
    await revisions.readSnapshot(connection, DOCUMENT_ID, null, 'Completed independent CMS equivalent for legacy programmes sidebar');
    await connection.commit();
    console.log('Critical Medical CMS completion saved as draft.');
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
    await pool.end();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
