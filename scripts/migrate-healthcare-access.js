/*
 * Local, one-time CMS migration for the Health & Nutrition service route.
 * It is deliberately idempotency-protected: an existing target slug aborts
 * instead of altering or duplicating a document.
 */
const pages = require("../src/models/pageManagement.model");
const sections = require("../src/models/pageSections.model");
const publishing = require("../src/models/pagePublishing.model");
const { pool } = require("../src/config/database");

const ADMIN_ID = 1;
const TARGET_SLUG = "healthcare-access";
const TARGET_URL = "/services/healthcare-access";
const HERO_MEDIA = { mediaId: 55, url: "/uploads/2025/05/health-and-nutrition1-1.png", alt: "Health and nutrition support" };
const PROGRAMME_MEDIA = { mediaId: 226, url: "/uploads/2025/05/PHOTO-2025-05-16-18-03-29.jpg", alt: "Health and nutrition programme" };
const DESCRIPTION = "Ensuring balanced meals, preventive care for healthy lives.";

async function main() {
  const [[existing]] = await pool.execute("SELECT id FROM admin_page_documents WHERE active_slug=?", [TARGET_SLUG]);
  if (existing) throw new Error(`A CMS document already owns '${TARGET_SLUG}' (ID ${existing.id}).`);

  const document = await pages.create({
    title: "Health & Nutrition",
    slug: TARGET_SLUG,
    description: DESCRIPTION,
    seoTitle: "Health & Nutrition | Sukachi Sawali Welfare Foundation",
    metaDescription: DESCRIPTION,
    featuredMediaId: HERO_MEDIA.mediaId,
  }, ADMIN_ID);

  await sections.create(document.id, {
    sectionType: "hero-banner",
    content: { widgets: [{ id: "healthcare-hero-title", type: "heading", content: { heading: "Health & Nutrition", richText: `<p>${DESCRIPTION}</p>`, image: HERO_MEDIA } }] },
    style: { backgroundImage: HERO_MEDIA, overlayColor: "rgba(2,13,25,.65)", paddingTop: "96px", paddingBottom: "96px" },
    advanced: { cmsSemantic: { role: "healthcare-hero", layout: "hero-banner", presentation: "shared-dynamic" } },
  }, ADMIN_ID);

  await sections.create(document.id, {
    sectionType: "text-image",
    content: { widgets: [{ id: "healthcare-overview", type: "text-editor", content: { heading: "Health & Nutrition", richText: `<p>${DESCRIPTION}</p>`, image: PROGRAMME_MEDIA } }] },
    style: { maxWidth: "1213px", paddingTop: "60px", paddingBottom: "60px" },
    advanced: { cmsSemantic: { role: "healthcare-overview", layout: "text-image", presentation: "shared-dynamic" } },
  }, ADMIN_ID);

  const [[homepageSection]] = await pool.execute("SELECT * FROM admin_page_sections WHERE id=? AND document_id=?", [35, 6]);
  if (!homepageSection) throw new Error("Homepage Health & Nutrition section (ID 35) was not found.");
  const content = JSON.parse(homepageSection.content);
  const style = JSON.parse(homepageSection.style);
  const service = content.widgets?.find((widget) => widget.id === "1a76dbde");
  if (!service) throw new Error("Homepage Health & Nutrition widget (1a76dbde) was not found.");
  service.content.button = { ...(service.content.button || {}), url: TARGET_URL };
  if (service.style?.elementor?.link) service.style.elementor.link.url = TARGET_URL;
  const serviceMedia = content.widgets?.find((widget) => widget.id === "4b8542a3");
  if (serviceMedia?.style?.elementor?.ekit_icon_box_btn_url) serviceMedia.style.elementor.ekit_icon_box_btn_url.url = TARGET_URL;
  await sections.update(35, {
    content,
    style,
    advanced: JSON.parse(homepageSection.advanced),
    isActive: Number(homepageSection.is_active) === 1,
    version: homepageSection.version,
  }, ADMIN_ID);

  const current = await pages.find(document.id);
  await publishing.mutate(document.id, current.version, ADMIN_ID, "publishing");

  const [createdSections] = await pool.execute(
    "SELECT id,section_type,section_order,is_active FROM admin_page_sections WHERE document_id=? ORDER BY section_order",
    [document.id],
  );
  console.log(JSON.stringify({ documentId: document.id, slug: TARGET_SLUG, sections: createdSections, homepageSectionUpdated: 35 }, null, 2));
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
}).finally(() => pool.end());
