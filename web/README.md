# JavaScript checks

From `web/`, use Node.js 22.13+ on the 22.x line or Node.js 24+ and run `npm ci`.

- `npm run lint` runs ESLint's recommended rules with zero warnings allowed, then checks Prettier formatting.
- `npm run lint:fix` applies Prettier and ESLint's automatic fixes. Review the diff and rerun `npm run lint`.
- `npm run format` applies only Prettier.

The commands run from the repository root to include browser code, Node tools and pipeline JavaScript. GitHub Actions runs the same check on pull requests and pushes to main. Keep generated bundles and vendor files out of both tools.

Prettier uses two spaces, single quotes and a target width of 110 columns. It leaves embedded shader source alone. See the root `.prettierignore` for two Three.js capture scripts with source-sensitive consumers. ESLint still checks both files.
