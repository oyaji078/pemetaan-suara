# figma-make-app

React + Vite + Tailwind CSS project running inside Figma Make.

## Development Server

A Vite development server is **already running** on `$PORT` (default 8443). You don't need to start it manually.

- Preview URL: The user can access the running app through the preview panel
- Hot reload: Changes to source files are reflected immediately

## Project Structure

This is the canonical project structure. Start with task-relevant files below. Only follow imports or inspect other files when required, when a documented path is missing, or when the repository contradicts this guide.

- `src/main.tsx` - React entrypoint; imports `src/index.css` and mounts `src/App.tsx` into the `#root` element
- `src/App.tsx` - Primary application component and the usual starting point for UI work
- `src/store.ts` - Prototype store (localStorage, NO server): users, vote data, session, and the single permission function `inScope`/`canManage`. Replace its internals with API calls when a backend exists
- `src/data.ts` - `statsFor()` aggregation (reads votes from the store), GeoJSON boundary loader, village index loader
- `src/data.check.ts`, `src/store.check.ts` - Consistency/permission checks; run with `node src/data.check.ts` and `node src/store.check.ts`
- `src/components/` - Map: `InteractiveMap` (Leaflet), `RegionBoundaryLayer`, `MapControls`, `RegionSelector`, `RegionDetail`, `Statistics`
- `src/admin/` - Lazy-loaded login and role panels (hash routes `#/masuk`, `#/panel`, `#/panel/pengguna`, `#/panel/data`): `AdminApp` (menu per role), `Login`, `Home`, `Users`, `Votes`, `admin.css`
- `public/geo/` - NTB boundary GeoJSON (BPS 2020 via HDX COD-AB), split per parent: `adm1`, `adm2`, `adm3/<regency>`, `adm4/<district>`, `adm5/<village>` (SLS = RT/RW/dusun/lingkungan, level 5, from the public BPS Wilkerstat web map via `scripts/fetch-sls.mjs`; shapes only, vote data is still per desa), plus `desa-index.json` (all 1,144 villages, no geometry). Bump `GEO_VERSION` in `src/data.ts` whenever these files change
- `public/fonts/` - Self-hosted DM Sans and Manrope (latin, variable woff2, SIL OFL), declared in `src/index.css` and preloaded in `index.html`
- Start view: `START_PATH` in `src/App.tsx` and `START_BOUNDS` in `src/components/InteractiveMap.tsx` must point at the same region (the map opens at those bounds before any GeoJSON loads)
- `scripts/extract-ntb.mjs` - One-off script that regenerates `public/geo/` (levels 1-4) from the HDX shapefiles
- `scripts/fetch-sls.mjs` - One-off, resumable script that downloads SLS boundaries per desa into `public/geo/adm5/`
- `src/index.css` - Global CSS entrypoint and Tailwind CSS v4 import
- `index.html` - Vite HTML shell containing the `#root` element and loading `src/main.tsx`
- `package.json` - Project dependencies and the Vite build, development, preview, and formatting scripts
- `vite.config.ts` - Vite configuration with React, Tailwind CSS v4, and Figma Make plugins plus the `@` alias for `src`
- `.mise.toml` - Toolchain versions for Node.js and pnpm

## Dependencies

- Runtime: React 19 and React DOM 19
- Styling: Tailwind CSS v4 with the `@tailwindcss/vite` plugin
- Build tooling: Vite 8, TypeScript 5.7, and `@vitejs/plugin-react`
- Formatting: oxfmt

## Styling

This project uses **Tailwind CSS v4** through the `@tailwindcss/vite` plugin configured in `vite.config.ts`. `src/index.css` imports Tailwind with `@import 'tailwindcss';`. Use Tailwind utility classes directly in JSX and put global CSS or Tailwind v4 theme customization in `src/index.css`. This scaffold does not need a Tailwind config file or PostCSS config.

`src/main.tsx` imports `src/index.css`, so global font wiring belongs in `src/index.css`. Keep CSS `@import` statements first, then add any `@font-face` rules and font-family defaults there.

Tailwind emits utility classes in `@layer utilities`, and CSS outside any cascade layer overrides every layer regardless of specificity. Put global element styles, such as resets and defaults for `body`, headings, `button`, or `input`, inside `@layer base { ... }` so utility classes on those elements still apply. Tailwind's Preflight already applies `box-sizing: border-box`, removes default margins, and sets `font: inherit` on form controls, so do not repeat those rules.
