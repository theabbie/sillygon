export function modelPayload(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw Error('Invalid model data');
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  const description = input.description === undefined ? '' : input.description;
  const model = input.model;
  const tags = input.tags === undefined ? [] : input.tags;
  if (!title || title.length > 100) throw Error('Title must be 1–100 characters');
  if (typeof description !== 'string' || description.length > 500)
    throw Error('Description must be at most 500 characters');
  if (typeof model !== 'string' || !model.trim() || model.length > 12000)
    throw Error('Code must be 1–12,000 characters');
  if (
    !Array.isArray(tags) ||
    tags.length > 8 ||
    tags.some((t) => typeof t !== 'string' || !/^[a-z0-9][a-z0-9-]{0,23}$/.test(t))
  )
    throw Error('Use up to 8 lowercase tags, each up to 24 characters');
  if (input.v !== undefined && input.v !== 1) throw Error('Unsupported model link version');
  const colors = input.colors === undefined ? {} : input.colors;
  if (
    !colors ||
    typeof colors !== 'object' ||
    Array.isArray(colors) ||
    Object.keys(colors).length > 12
  )
    throw Error('Use up to 12 color slots');
  const cleanColors = {};
  for (const [key, value] of Object.entries(colors)) {
    if (
      !/^[a-z][a-z0-9_]{0,31}$/.test(key) ||
      !value ||
      typeof value.label !== 'string' ||
      !value.label.trim() ||
      value.label.length > 40 ||
      typeof value.default !== 'string' ||
      !/^#[0-9a-f]{6}$/i.test(value.default)
    )
      throw Error('Each color needs a slot name, label, and #RRGGBB default');
    cleanColors[key] = { label: value.label.trim(), default: value.default };
  }
  return {
    title,
    description: description.trim(),
    model,
    tags: [...new Set(tags)],
    colors: cleanColors,
  };
}
