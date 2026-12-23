# Above the Smog – Brașov
Experimental estimate of which altitudes are likely above the winter smog. Not medical or mountain-safety advice.

- `src/config.js` thresholds (starting assumptions, not validated), `src/estimate.js` method, `src/sources.js` data sources
- `scripts/update-site.mjs` runs on GitHub's schedule (`.github/workflows/update.yml`) and builds the site; `state/` holds saved predictions
- `public/` the app, `dev/` sample data for development only, `src/worker.js` and `wrangler.jsonc` optional Cloudflare version with a reports API
- `npm test`, `npm run dev`. See `docs/`
