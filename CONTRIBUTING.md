# Contributing to Sillygon

Open an issue for a reproducible bug or a proposed behavior change. Include the affected surface (marketplace, editor, or ChatGPT viewer), browser, model code, and the smallest steps that reproduce it. Remove private information from screenshots and shared links.

For a contribution:

1. Fork and clone the repository, then run `npm ci`.
2. Make a focused change. Preserve published MCP resource aliases and existing model-link formats.
3. Run `npm run format:check` and `npm run build`. Use `npm run format` to apply formatting.
4. Check the behavior affected by your change and describe what you verified in the pull request. Do not claim checks you did not run.

Keep model generation in browser workers. Do not introduce server-side mesh generation or persist ChatGPT drafts without discussing the architecture change. Keep user-provided text out of HTML injection sinks, and keep CAPTCHA and server validation on public publishing endpoints.

Vendor upgrades should include the package version, upstream source, license, and compatibility notes. Do not reformat vendor files. New features should have functional controls, accessible labels, and usable mobile layouts.

See [development and deployment](docs/development.md) for configuration. Contributions are distributed under this repository's GPL-3.0-or-later license.
