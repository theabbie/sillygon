# Development and deployment

## Install and build

Use Node.js 22 or newer. `npm ci` uses the committed lockfile and the npmjs registry configured in `.npmrc`.

```sh
npm ci
npm run build
```

Build before starting Wrangler: the MCP server imports the generated viewer HTML and modeling reference from `dist/mcp/`.

## Configuration

The repository contains the live instance's public deployment configuration, including public reCAPTCHA site key, Firebase site ID, Cloudflare account ID, and KV namespace ID. These identify resources; they are not access credentials. Deploying requires your own authenticated CLI sessions.

For a fork, update these locations before deployment:

| File                                   | Settings                                                                     |
| -------------------------------------- | ---------------------------------------------------------------------------- |
| `wrangler.jsonc`                       | Worker name, your account, and your KV namespace binding (`MODELS`).         |
| `.firebaserc`                          | Your Firebase project.                                                       |
| `firebase.json`                        | Your Firebase Hosting site. Preserve `/models/**` rewrites to `/index.html`. |
| `public/config.json`                   | Public API URL and reCAPTCHA site key.                                       |
| `api/worker.js`                        | Allowed marketplace origin and domain-verification response.                 |
| `api/mcp.js`                           | Viewer origin and CSP resource/connect domains.                              |
| `scripts/build-mcp.mjs`                | Static viewer asset origin.                                                  |
| `public/`, `mcp/index.html`, `plugin/` | Your public URLs, support contact, policy text, and plugin listing metadata. |

The original domain-verification token is public verification material, not an API credential. A fork should replace it with its own portal challenge or remove that route.

Create a reCAPTCHA key for your website hostname. Store only its public site key in `public/config.json`. Configure its secret separately:

```sh
npx wrangler secret put RECAPTCHA_SECRET
```

For local Wrangler development, put `RECAPTCHA_SECRET` in `.dev.vars`. That file is ignored by Git. Publishing also verifies the CAPTCHA hostname in `api/worker.js`; configure it for your intended deployment. Never disable verification on a public endpoint.

## Local preview

For a static-only preview, serve the build directory:

```sh
python3 -m http.server 8080 --directory dist
```

Open `http://localhost:8080/`. The local editor and browser modeling work without publishing. The production API restricts browser requests to the live marketplace origin, so a localhost preview cannot use its catalogue or publish endpoint.

For a complete local setup, use your own local KV data and Worker:

1. Configure the allowed origin in `api/worker.js` as `http://localhost:8080`.
2. Point `public/config.json` at `http://localhost:8787`.
3. Set the viewer origin in `api/mcp.js` and `scripts/build-mcp.mjs` to `http://localhost:8080`.
4. Build, seed your local KV namespace, and run `npx wrangler dev` alongside the static server.

Python's static server does not implement model-link rewrites. Use Firebase Hosting's emulator (`firebase emulators:start --only hosting`) when checking direct `/models/<id>` links, and match its origin in the configuration above.

## Initialize the catalogue

The API expects a `catalog:v1` record. This is a persisted data-schema key, not a versioned source file. The seed generator creates three example boxes and their catalogue:

```sh
npm run seed
npx wrangler kv bulk put seed.json --binding MODELS --local
```

For a **new** remote namespace, use `--remote` instead of `--local`. Seeding replaces the legacy catalogue; do not run it against a production catalogue you intend to keep. Published entries are stored separately as `published:<id>`.

## Deploy

Install/authenticate Firebase CLI and Wrangler with the accounts that own your configured resources. Build first, deploy static assets, then deploy the Worker that references them:

```sh
npm run build
firebase deploy --only hosting
npx wrangler deploy
```

The static asset deployment must precede a Worker deployment when the viewer references new content-hashed worker URLs.

## MCP compatibility

The canonical resource is `ui://sillygon/viewer.html`. Older published plugin definitions and existing chats retain their original resource URIs. The server registers those URIs as aliases to the same HTML; keep these aliases when refactoring. Removing one can break an installed plugin even when the current tool definitions work.

Follow-up calls preserve `project_id` and send the current `expected_revision`. New projects omit both. Browser-generated success/error context is authoritative for geometry; the MCP response alone does not prove a render succeeded.

The viewer reads legacy browser storage keys for continuity, then writes current `sillygon:` keys. Do not replace these compatibility reads with an unrelated new session on every edit.

## Plugin package

```sh
npm run package:plugin
```

This writes `sillygon-plugin.zip` from `plugin/` with `plugin.json`, `mcp.json`, icons, and `skills/sillygon-modeling/SKILL.md` at the expected archive paths. It excludes application code, credentials, local audit artifacts, and generated website files. The MCP endpoint serves the app at runtime. Portal publication and review remain separate from packaging.
