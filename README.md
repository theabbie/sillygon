<div align="center">

<img src="public/favicon.svg" width="64" height="64" alt="Sillygon logo">

# Sillygon

**Create 3D models in ChatGPT. Refine them in your browser. Share what you make.**

[Install in ChatGPT](https://chatgpt.com/plugins/plugin_asdk_app_6b1bc14107548191802352f9d8f665b6) · [Explore the marketplace](https://sillygon.web.app) · [Modeling guide](https://sillygon.web.app/llms.txt)

![License: GPL-3.0-or-later](https://img.shields.io/badge/license-GPL--3.0--or--later-blue)
![Browser rendering](https://img.shields.io/badge/rendering-WebAssembly-orange)
![MCP app](https://img.shields.io/badge/ChatGPT-MCP_app-222222)

</div>

![Sillygon running inside ChatGPT, displaying a bowl of noodles with editable model controls.](docs/assets/hero.png)

Sillygon is an open-source 3D modeling app and model marketplace. ChatGPT writes Forma code, and the app generates the geometry locally with WebAssembly. An interactive viewer lets you orbit the model, adjust individual colors, edit its source, and download the result.

## Make something

[Install Sillygon in ChatGPT](https://chatgpt.com/plugins/plugin_asdk_app_6b1bc14107548191802352f9d8f665b6), mention `@Sillygon`, and try:

> Make a red cube with 20 mm sides.

> Create a storage box with a separate yellow lid and a blue body.

> Make the walls thinner, then inspect the model from above.

Follow-up edits reuse the current viewer session. The app can report generation errors back to the conversation for correction and send a rendered screenshot when visual inspection is requested. Geometry generation is asynchronous: a tool response requests a render; the viewer reports whether it succeeded.

## What you can do

- **Model inside ChatGPT:** create and revise models in an embedded viewer, with light and dark themes.
- **Edit directly:** change source code, title, description, tags, and independent color slots.
- **Inspect the result:** request screenshots from the reset view or a specified camera angle.
- **Export:** download GLB with materials, STL geometry, or OBJ geometry.
- **Browse and customize:** search, filter, and paginate through public models, with browser-generated previews and hover rotation.
- **Share a model:** copy an ID-based link that opens its viewer automatically. Phones use bottom drawers and native sharing where available.

No account or payment is required to use the marketplace. ChatGPT access is handled by ChatGPT.

## Publish to the marketplace

The viewer's **Publish** button opens the [Sillygon marketplace](https://sillygon.web.app) editor with the current working model, metadata, and colors encoded in the URL fragment. Opening this link creates an editable draft; it does not publish anything.

Review the model, complete reCAPTCHA, and select **Publish**. The API validates the source before storing the public model in Cloudflare KV. Selecting Publish accepts the displayed terms and **CC BY 4.0** license. Editing an existing public model creates a new model when published; it does not overwrite the original.

Published models receive links such as `https://sillygon.web.app/models/<id>`. Closing their viewer returns to the homepage. Catalogue updates can take time to propagate through KV and HTTP caches; the publisher's browser displays the accepted model immediately.

Agents outside ChatGPT can use the [modeling and link-format guide](https://sillygon.web.app/llms.txt) to create drafts that open in the same editor.

## How it works

```mermaid
flowchart LR
    ChatGPT -->|MCP tools and UI resource| Worker[Cloudflare Worker]
    Worker -->|Source and metadata| Viewer[ChatGPT viewer]
    Viewer -->|Generate and export locally| WASM[Forma WASM + Filament]
    Viewer -->|Draft link| Marketplace[Static marketplace and editor]
    Marketplace -->|Validate and publish| Worker
    Worker --> KV[Cloudflare KV]
```

The marketplace and embedded viewer are static browser applications hosted on Firebase. The Cloudflare Worker supplies the MCP endpoint, public catalogue API, and publishing validation. It does not generate the ChatGPT viewer's meshes or store its draft sessions.

The marketplace uses Sculta, while the embedded viewer uses a pinned Forma runtime. Their versions are intentionally explicit; updating one engine requires checking syntax and export compatibility. Filament handles interactive rendering. The MCP tools are:

| Tool                     | Purpose                                                      |
| ------------------------ | ------------------------------------------------------------ |
| `get_modeling_reference` | Read the bundled modeling reference and documentation links. |
| `show_model`             | Create or update a viewer session, or request a screenshot.  |

The [bundled modeling skill](plugin/skills/sillygon-modeling/SKILL.md) documents metadata, colors, follow-up revisions, error recovery, screenshots, and publishing.

## Develop locally

Requires **Node.js 22+** and npm. Python 3 is only needed to package the ChatGPT plugin.

```sh
npm ci
npm run build
```

The build produces `dist/`, including the marketplace, the `/mcp/` viewer, browser workers, WASM runtimes, and bundled modeling reference. UI assets use content hashes so a new page does not load stale JavaScript.

```sh
npm run format         # Format first-party source and documentation
npm run format:check   # Check formatting
npm run package:plugin # Create sillygon-plugin.zip
```

The checked-in deployment settings describe the live Sillygon instance. For a local API or your own deployment, follow [Development and deployment](docs/development.md). Secrets belong in ignored `.dev.vars` files or Cloudflare secret bindings.

## Project layout

| Path       | Contents                                                                     |
| ---------- | ---------------------------------------------------------------------------- |
| `src/`     | Marketplace, editor, rendering, and shared model validation.                 |
| `mcp/`     | ChatGPT app, screenshot bridge, browser worker, and pinned Forma runtime.    |
| `api/`     | MCP server and catalogue/publishing Worker.                                  |
| `public/`  | Static markup, styles, policy pages, icons, and Filament runtime.            |
| `scripts/` | Build, modeling-reference extraction, seed generation, and plugin packaging. |
| `plugin/`  | Plugin manifest, icons, MCP connection, and modeling skill.                  |
| `docs/`    | Contributor documentation and README assets.                                 |

## Contributing

Bug reports, focused fixes, and improvements to modeling workflows are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for the workflow and [SECURITY.md](SECURITY.md) for private vulnerability reporting.

## License and credits

Sillygon source is licensed under **[GPL-3.0-or-later](LICENSE)**. Models published through the marketplace use **CC BY 4.0** under the publishing terms; this is separate from the application source license.

Built with [Forma](https://github.com/wrong-nebula/forma), [Sculta](https://github.com/wrong-nebula/sculta), [Filament](https://github.com/google/filament), the Model Context Protocol SDKs, and Lucide. Vendored libraries retain their own licenses; see [THIRD_PARTY.md](THIRD_PARTY.md).
