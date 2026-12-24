# Third-party software

Third-party components retain their own copyright and license terms. Sillygon source is GPL-3.0-or-later; the full text is in [LICENSE](LICENSE).

| Component | Version | License          | Location / upstream source                                                                                                               |
| --------- | ------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Forma     | 0.4.5   | GPL-3.0-or-later | `mcp/vendor/forma/`; [source](https://github.com/wrong-nebula/forma), [npm release](https://www.npmjs.com/package/forma-3d/v/0.4.5).     |
| Sculta    | 0.4.6   | GPL-3.0-or-later | Installed through npm; [source](https://github.com/wrong-nebula/sculta), [npm release](https://www.npmjs.com/package/sculta-3d/v/0.4.6). |
| Filament  | 1.53.4  | Apache-2.0       | `public/vendor/filament/`; [source](https://github.com/google/filament/tree/v1.53.4).                                                    |

The vendored Forma and Filament distributions include their original license files and package metadata. The build copies the Sculta license alongside its WASM binary. Forma's included package metadata documents its WASM build command; Filament's upstream repository documents its WebAssembly build.

Additional npm dependencies, including the MCP SDKs, Lucide, Zod, esbuild, and Prettier, are pinned through `package-lock.json`. Their license texts are distributed in their respective packages. The README screenshot demonstrates the app inside ChatGPT; ChatGPT branding belongs to OpenAI and does not imply endorsement.
