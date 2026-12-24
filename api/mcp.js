import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { z } from 'zod';
import widgetHtml from '../dist/mcp/index.html';
import referenceTexts from '../dist/mcp/reference.json';
const randomUUID = () => crypto.randomUUID();
import { DEMO_SOURCE } from '../mcp/demo.js';
const URI = 'ui://sillygon/viewer.html';
// URI aliases are protocol compatibility, not separate viewer implementations.
const legacyViewerUris = [2, 3].map((version) => `ui://sillygon/viewer-v${version}.html`);
const origin = 'https://sillygon.web.app';
const code = z.string().trim().min(1).max(12000);
const colorsSchema = z
  .record(
    z.string().regex(/^[a-z][a-z0-9_]{0,31}$/),
    z.object({
      label: z.string().trim().min(1).max(40),
      default: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    }),
  )
  .refine((value) => Object.keys(value).length <= 12, 'Use at most 12 color slots');
const metadataFields = {
  description: z
    .string()
    .max(500)
    .optional()
    .describe('Optional model description; preserve on follow-up edits.'),
  tags: z
    .array(z.string().regex(/^[a-z0-9][a-z0-9-]{0,23}$/))
    .max(8)
    .optional(),
  colors: colorsSchema
    .optional()
    .describe(
      'Independent named color slots. Use {{color.slot}} in source; each slot has label and default #RRGGBB. Preserve all slots on edits and inspection.',
    ),
};
const modelOutput = {
  project_id: z.string(),
  revision: z.number().int().positive(),
  title: z.string(),
  code: z.string(),
  ...metadataFields,
  snapshot_request: z.string().optional(),
  snapshot_camera: z
    .object({
      yaw_degrees: z.number().optional(),
      elevation_degrees: z.number().optional(),
      distance: z.number().optional(),
    })
    .optional(),
  snapshot_status: z.string().optional(),
};
const annotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};
const reply = (model) => ({
  structuredContent: model,
  content: [{ type: 'text', text: JSON.stringify(model) }],
  _meta: { 'openai/outputTemplate': URI, 'openai/widgetSessionId': model.project_id },
});
export function createMcpServer() {
  const server = new McpServer(
    {
      name: 'sillygon',
      title: 'Sillygon',
      version: '5.1.0',
      description:
        'Create, refine, inspect, and download 3D models with ChatGPT, powered by Forma WebAssembly in your browser.',
    },
    {
      instructions:
        'Sillygon provides modeling references and a browser-based 3D viewer. Model generation and exports run locally in WebAssembly. The show_model tool creates or updates a viewer session and can request a screenshot for visual inspection. Rendering and screenshots complete asynchronously in the app. MCP viewer sessions do not store models on the server. Public publishing is a separate website action requiring user review, reCAPTCHA, and acceptance of the displayed license and terms.',
    },
  );
  // Published plugin definitions and existing conversations retain older resource URIs.
  for (const [name, uri] of [
    ['model-viewer', URI],
    ...legacyViewerUris.map((uri, index) => [`model-viewer-legacy-${index}`, uri]),
  ]) {
    server.registerResource(name, uri, {}, async () => ({
      contents: [
        {
          uri,
          mimeType: 'text/html;profile=mcp-app',
          text: widgetHtml,
          _meta: {
            'openai/widgetCSP': { redirect_domains: [origin] },
            'openai/ui': { availableDisplayModes: ['fullscreen'] },
            ui: {
              domain: origin,
              prefersBorder: true,
              csp: { connectDomains: [origin], resourceDomains: [origin, 'data:', 'blob:'] },
            },
          },
        },
      ],
    }));
  }
  server.registerTool(
    'get_modeling_reference',
    {
      title: 'Forma modeling reference',
      description:
        'Read bundled Forma syntax and direct links to full documentation. Choose all for every bundled topic.',
      inputSchema: {
        topic: z.enum(['all', 'deform', 'curves', 'uv', 'remesh', 'scene']).optional(),
      },
      annotations,
    },
    async ({ topic }) => {
      const topics =
        topic === 'all' ? ['main', 'deform', 'curves', 'uv', 'remesh', 'scene'] : [topic || 'main'];
      const references = await Promise.all(
        topics.map(async (name) => ({ type: 'text', text: `# ${name}\n${referenceTexts[name]}` })),
      );
      return {
        content: [
          ...references,
          {
            type: 'text',
            text: "Sillygon color placeholders: use body = box(20,20,20) | mat('body', color={{color.body}}). Pass colors={body:{label:'Body',default:'#ff0000'}} to show_model. Supply title, description, tags, and all colors on each update or inspection. Every slot gets its own viewer picker; different parts can use different slots. Metadata and source are editable and carried into Publish links. Placeholder expansion is done by Sillygon before Forma evaluation. Full upstream documentation links follow. Open these with web browsing when available; links do not automatically load their contents. Prefer the bundled reference for this installed WASM version. Scene exports include named parts: assign material/geometry operations back to the named part.",
          },
          {
            type: 'resource_link',
            uri: 'https://github.com/wrong-nebula/forma/blob/main/docs/README.md',
            name: 'Forma full documentation',
            description:
              'Documentation hub: tutorials, how-to guides, API references, and architecture.',
          },
          {
            type: 'resource_link',
            uri: 'https://raw.githubusercontent.com/wrong-nebula/forma/main/llms.txt',
            name: 'Forma documentation index',
            mimeType: 'text/plain',
          },
          {
            type: 'resource_link',
            uri: 'https://github.com/wrong-nebula/forma/blob/main/SKILL.md',
            name: 'Forma agent modeling guide',
            description: 'Syntax, modeling workflows, and example recipes.',
          },
        ],
      };
    },
  );
  server.registerTool(
    'show_model',
    {
      title: 'Sillygon',
      description:
        'Create, update, or visually inspect the browser model viewer. Use action=inspect to request a screenshot; the browser sends the image to the conversation asynchronously without editing the model. For follow-up edits, reuse project_id and expected_revision; do NOT omit project_id. Only omit project_id for a genuinely new separate model. Supply complete Forma source and model metadata, including named color slots; the browser generates the geometry.',
      inputSchema: {
        ...metadataFields,
        camera: z
          .object({
            yaw_degrees: z
              .number()
              .min(-360)
              .max(360)
              .optional()
              .describe(
                'Azimuth: 0 faces +Z, 90 faces +X. Default reset angle is about 28.65 degrees.',
              ),
            elevation_degrees: z
              .number()
              .min(-89)
              .max(89)
              .optional()
              .describe('Elevation above horizon. Default reset angle is about 45.84 degrees.'),
            distance: z
              .number()
              .min(1.4)
              .max(8)
              .optional()
              .describe(
                'Zoom distance in normalized model units. Default 3; larger means farther away.',
              ),
          })
          .optional()
          .describe(
            'Inspection camera only. Omitted fields use Reset view defaults; does not move the user camera.',
          ),
        action: z
          .enum(['render', 'inspect'])
          .default('render')
          .describe(
            'render creates/edits geometry; inspect requests a screenshot of the current viewer without editing.',
          ),
        code: code.optional(),
        title: z.string().trim().min(1).max(100).optional(),
        project_id: z.string().min(1).max(100).optional(),
        expected_revision: z
          .number()
          .int()
          .positive()
          .max(Number.MAX_SAFE_INTEGER - 1)
          .optional(),
      },
      outputSchema: modelOutput,
      annotations: { ...annotations, readOnlyHint: false, idempotentHint: false },
      _meta: {
        ui: { resourceUri: URI },
        'openai/outputTemplate': URI,
        'openai/widgetAccessible': true,
      },
    },
    async ({
      action,
      camera,
      code: source,
      title = 'Untitled model',
      description = '',
      tags = [],
      colors = {},
      project_id,
      expected_revision,
    }) => {
      if (action === 'inspect') {
        if (!project_id || !expected_revision || !source)
          return {
            isError: true,
            content: [
              {
                type: 'text',
                text: 'Inspect requires the current project_id, expected_revision, code and title from the conversation/viewer context.',
              },
            ],
          };
        return reply({
          project_id,
          revision: expected_revision,
          title,
          description,
          tags,
          colors,
          code: source,
          snapshot_request: randomUUID(),
          snapshot_camera: camera || {},
          snapshot_status: 'requested; wait for the browser image message before visual evaluation',
        });
      }
      if (project_id && (!source || !expected_revision))
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: 'An update needs complete code and expected_revision. Reuse the current project_id.',
            },
          ],
        };
      return reply({
        project_id: project_id || randomUUID(),
        revision: project_id ? expected_revision + 1 : 1,
        title,
        description,
        tags,
        colors,
        code: source || DEMO_SOURCE,
      });
    },
  );
  return server;
}

export async function handleMcp(request, ctx) {
  const originHeader = request.headers.get('Origin');
  const headers = {
    'Cache-Control': 'no-store',
    Vary: 'Origin',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Accept, MCP-Protocol-Version, Mcp-Session-Id',
    'Access-Control-Expose-Headers': 'Mcp-Session-Id',
  };
  if (originHeader === origin) headers['Access-Control-Allow-Origin'] = origin;
  if (originHeader && originHeader !== origin)
    return new Response('Origin not allowed', { status: 403, headers });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (request.method !== 'POST')
    return new Response('Use an MCP client to POST to this endpoint.', {
      status: 405,
      headers: { ...headers, Allow: 'POST, OPTIONS' },
    });
  const server = createMcpServer();
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
    maxRequestBodySize: 64000,
  });
  try {
    await server.connect(transport);
    const result = await transport.handleRequest(request);
    // JSON transport finishes the response before disposing request-local state.
    const body = await result.arrayBuffer();
    const responseHeaders = new Headers(result.headers);
    for (const [key, value] of Object.entries(headers)) responseHeaders.set(key, value);
    return new Response(body.byteLength ? body : null, {
      status: result.status,
      headers: responseHeaders,
    });
  } catch (error) {
    console.error('MCP request failed', error.name);
    return Response.json(
      {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32603, message: 'Unable to process the MCP request. Please retry.' },
      },
      { status: 500, headers },
    );
  } finally {
    await server.close().catch(() => {});
  }
}
