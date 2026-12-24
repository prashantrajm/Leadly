import { defineConfig } from "astro/config";

export default defineConfig({
	// Canonical and share-image URLs are only emitted when this is set.
	site: process.env.SITE_URL || undefined,
	// `cookie` is a dependency only because Astro's prerender bundle imports it
	// from here, and Bun's isolated installs don't expose Astro's own copy.
});
