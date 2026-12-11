# AgentWeather on Vercel

The Next.js dashboard exports static files into `out/`. Its browser code refreshes the public input and forecast feeds independently. GitHub Actions publishes those feeds. The `prebuild` step copies the archive and research figures from the repository's dashboard and notebook directories.

## Build and test

From `web/`, run `npm ci`, `npm run build`, and `npm test`. The browser tests serve the exported files and use Microsoft Edge by default. Set `PLAYWRIGHT_CHANNEL=chrome` to use an installed Chrome browser.

## Vercel preview

For a Git deployment, use `web` as the project root and enable **Include source files outside of the Root Directory in the Build Step** so the build can read the existing assets. Use the **Other** framework preset to serve the static export. The build command is `npm run build` and the output directory is `out`. The frontend reads public data and requires no Vercel environment variables.

Use the migration branch for preview testing. Verify the production URL from a signed-out browser before replacing the Streamlit link. The Vercel app serves static files and needs no warm-up process.
