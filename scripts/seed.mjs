import { writeFile } from 'node:fs/promises';
const material = '| mat("body", color={{color.body}}, metallic=0.05, roughness=0.35)';
const models = [
  {
    id: 'everyday-box',
    title: 'Everyday box',
    description: 'A simple solid box.',
    tags: ['solid'],
    colors: { body: { label: 'Body', default: '#e8a16b' } },
    model: `units("mm")\nbody = box(60, 60, 45) ${material}`,
  },
  {
    id: 'open-box',
    title: 'Open box',
    description: 'An open container with a 3 mm wall.',
    tags: ['container'],
    colors: { body: { label: 'Body', default: '#8ba89a' } },
    model: `units("mm")\nbody = box(70, 55, 40) | cut(box(64, 49, 40) | move(0, 0, 3)) ${material}`,
  },
  {
    id: 'lidded-box',
    title: 'Lidded box',
    description: 'A box with a contrasting raised lid.',
    tags: ['container', 'lid'],
    colors: {
      body: { label: 'Body', default: '#a8b5ce' },
      lid: { label: 'Lid', default: '#e7cf91' },
    },
    model: `units("mm")\nbody = box(65, 50, 35) | cut(box(59, 44, 35) | move(0, 0, 3)) ${material}\nlid = box(67, 52, 4) | move(0, 0, 24) | mat("lid", color={{color.lid}}, metallic=0.05, roughness=0.35)`,
  },
].map((m, i) => ({
  schema_version: 1,
  ...m,
  license: 'CC-BY-4.0',
  created_at: `2026-12-11T00:00:0${i}Z`,
}));
const catalog = { version: '2026-12-11-1', items: models };
await writeFile(
  'seed.json',
  JSON.stringify(
    [
      { key: 'catalog:v1', value: JSON.stringify(catalog) },
      ...models.map((m) => ({ key: `model:${m.id}`, value: JSON.stringify(m) })),
    ],
    null,
    2,
  ),
);
