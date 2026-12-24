---
name: sillygon-modeling
description: Create, edit, inspect, and export 3D models with Sillygon's MCP viewer, or generate editable Sillygon model links. Use for Sillygon modeling requests, configurable component colors, follow-up model changes, and publishing handoffs.
---

# Sillygon modeling

Use the connected Sillygon tools `get_modeling_reference` and `show_model` to
create browser-rendered Forma models. The tool returns source and viewer state;
geometry is evaluated in the browser. The marketplace editor runs Sculta.

## Create a model

1. Read `get_modeling_reference` before using unfamiliar modeling syntax. Its
   default response covers core syntax; topics are `deform`, `curves`, `uv`,
   `remesh`, `scene`, or `all`. Prefer this bundled reference for the MCP engine.
2. Write complete source with explicit units, such as `units("mm")`. Assign each
   visible component to a named variable. Assign material operations as part of
   that pipeline, or reassign the result: `body = body | mat(...)`.
3. Call `show_model` with `action: "render"`, `code`, `title`, optional
   `description`, relevant `tags`, and `colors`. Omit `project_id` only for the
   first generation or a genuinely separate new model.
4. Wait for the browser's `generation_succeeded` or `generation_failed` context.
   A tool response alone is not proof of successful geometry or appearance.

Code is limited to 12,000 characters. Use self-contained geometry without
external files or imports. A title is 1–100 characters, description at most
500 characters, and tags are up to eight lowercase slugs of at most 24
characters each (`[a-z0-9][a-z0-9-]*`). Dimensions are in the declared unit;
`sphere(30)` means a radius of 30, not a diameter of 30.

## Configurable component colors

Expose intended configurable materials with unquoted `{{color.SLOT}}`
placeholders and matching `colors` metadata. Sillygon expands each placeholder
to an sRGB tuple before passing the code to Forma. Do not surround a placeholder
with extra parentheses or quotes.

Example `show_model` arguments:

```json
{
  "action": "render",
  "title": "Two-tone box",
  "description": "A box with a contrasting raised lid.",
  "tags": ["box", "lid"],
  "colors": {
    "body": { "label": "Body", "default": "#4b91c4" },
    "lid": { "label": "Lid", "default": "#efc45a" }
  },
  "code": "units(\"mm\")\nbody = box(40,30,20) | mat(\"body\", color={{color.body}}, roughness=0.35)\nlid = box(42,32,3) | move(0,0,14) | mat(\"lid\", color={{color.lid}}, roughness=0.35)"
}
```

Each slot has a label of 1–40 characters and a six-digit `#RRGGBB` default.
There may be up to 12 slots. Keys match `[a-z][a-z0-9_]{0,31}`. Every placeholder
must have a matching definition. Independent slots produce independent UI
pickers; components using the same slot share a color.

## Follow-up changes and viewer edits

For edits, call the same `show_model` tool with the same `project_id`, the latest
`expected_revision`, complete revised `code`, and complete current metadata
(`title`, `description`, `tags`, `colors`). Omitting metadata resets it to defaults.
Do not create a new project merely because the user requests a follow-up.

The browser editor can change source, metadata, and color defaults. Read the
latest viewer context rather than assuming your previous tool call is current.
The result's `revision` advances on render edits, and its widget session ID
remains the project ID. This is how follow-ups reuse the existing viewer.

The server does not store private MCP model history, so do not claim to retrieve
an earlier private version from a database. Use the available conversation and
viewer context, or ask for the missing source when needed.

## Render-error recovery

When the browser reports `generation_failed`, use its exact error, failed source,
metadata, and failed revision. A previously valid model may remain visible;
that does not mean the new revision succeeded.

Correct the source, consult the reference when necessary, and call `show_model`
with the same `project_id` and `expected_revision` set to the failed revision.
Preserve all metadata and color slots. The viewer automatically sends a short
error message to request repair, with bounded automatic attempts; the wand is
available for a manual retry. If the host does not deliver that message, do not
claim automatic repair occurred. Explain a remaining failure instead of looping
without a changed diagnosis.

## Visual inspection

When asked to inspect appearance, call `show_model` with `action: "inspect"`,
current `project_id`, `expected_revision`, `code`, and all current metadata.
Optional `camera` fields:

- `yaw_degrees`: -360 to 360; 0 faces +Z and 90 faces +X.
- `elevation_degrees`: -89 to 89; positive values look down from above.
- `distance`: 1.4 to 8 in normalized model units; larger is farther away.

Omitted fields use Reset view defaults (about 28.65° yaw, 45.84° elevation,
distance 3). Inspection does not advance the revision and restores the user's
camera afterward. Wait for the actual browser image message before evaluating
it. `snapshot_status: requested` is only an acknowledgment. If no image arrives,
say that visual inspection is unconfirmed; do not infer visual observations from
code or claim to have seen a screenshot.

## Downloads and publishing

The viewer provides reset, rotation, and GLB/STL/OBJ downloads. GLB preserves
materials; STL is geometry-only; OBJ is a single file without a companion MTL.
Embedded downloads open a browser page carrying the current model in a fragment.

The Publish button encodes the last working model and its metadata and opens the
external Sillygon editor. The user can edit it and publish after completing the
visible reCAPTCHA checkbox. A notice states that selecting Publish confirms
publishing rights and accepts the Terms, Privacy Policy, and CC BY 4.0 license;
there is no separate terms checkbox. Do not publish on the user's behalf or
claim the MCP tools have published a catalog entry. There are no purchase,
shipping, private-draft retrieval, or catalog-deletion MCP tools.

## Model links for agents without the MCP viewer

Use https://sillygon.web.app/llms.txt for the website's current link format and
https://github.com/wrong-nebula/sculta/blob/main/SKILL.md for upstream modeling
examples. Upstream syntax may be newer than the installed engine.

After writing code, provide a clickable link to open it for editing and
publishing. Encode a JSON payload containing `v: 1`, `title`, optional
`description`, `tags`, `colors`, and **`model`** (the full source string).
The website link uses `model`; the MCP tool uses `code`.

Generate the encoding with a code tool, not by composing base64 manually:

```python
import base64, json
payload = {
    "v": 1,
    "title": title,
    "description": description,
    "tags": tags,
    "colors": colors,
    "model": code,
}
encoded = base64.urlsafe_b64encode(
    json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
).decode("ascii").rstrip("=")
url = "https://sillygon.web.app/#model=" + encoded
```

Return `[Open and publish your model](URL)`. Do not insert whitespace into the
URL. Valid code opens and runs in the editor; the fragment clears whether valid
or invalid. A link is not a published entry, and anyone holding it can read the
embedded code and metadata.
