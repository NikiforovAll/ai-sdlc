import { defineConfig } from 'astro/config';
import annotate from './src/integrations/annotate.ts';

export default defineConfig({
  // The annotation write path. Its only hook is `astro:server:setup`, so it is
  // inert in a build — `export` carries no annotation layer (D-ANN-5).
  integrations: [annotate()],
  // A project site on GitHub Pages is served from `/<repo>/`, not from the root.
  // The CLI never sets this, so `serve`, `export` and `npm run dev` stay at `/`.
  ...(process.env.AISDLC_BASE ? { base: process.env.AISDLC_BASE } : {}),
  // Astro's dev toolbar sits in the same bottom-center slot as the impeccable live bar.
  devToolbar: { enabled: false },
  // `ai-sdlc export` builds in a root of its own under `.aisdlc-roots/exports/`, and
  // a dev server on this package's root would otherwise watch every file it writes.
  vite: { server: { watch: { ignored: ['**/.aisdlc-roots/exports/**'] } } },
  // Two Astro processes on this package's root share one cache, and the second to
  // start breaks the first ("Failed to load url /.astro/content-assets.mjs"). The
  // CLI gives each process a root of its own; a script that runs on this root
  // directly (the run-ai-sdlc driver) gives each process a cache of its own here.
  ...(process.env.AISDLC_CACHE_DIR ? { cacheDir: process.env.AISDLC_CACHE_DIR } : {}),
});
