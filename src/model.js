export function compile(model, selected = {}) {
  const colors = model.colors || {};
  return model.model.replace(/\{\{color\.([a-z][a-z0-9_]*)\}\}/g, (_, key) => {
    if (!colors[key]) throw Error(`Unknown color: ${key}`);
    const hex = selected[key] || colors[key].default;
    if (!/^#[0-9a-f]{6}$/i.test(hex)) throw Error(`Invalid color: ${key}`);
    return (
      '(' +
      [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(6)).join(',') +
      ')'
    );
  });
}
