# Shared CMS Rendering Foundation

This is a dormant, framework-neutral compatibility layer. It reads the current
CMS JSON without mutating it and normalizes both native CMS and imported
Elementor/ElementsKit shapes. No existing Admin or public route imports it in
Phase 2.

The next phase can adapt the normalized contract into a single React renderer
used by both Admin draft preview and the public frontend.
