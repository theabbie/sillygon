// The hardcoded modeling instructions live here. No LLM or API key is required.
export const DEMO_SOURCE = `units("mm")
flange = box(80, 50, 8)
  | bevel(vertical, 4)
  | cut(cyl(10, 20))
  | cut(cyl(3, 20), at=[
      (-28,-14,0), (-28,14,0),
      (28,-14,0), (28,14,0)])
  | mat("sage", color=(0.36,0.68,0.58),
      metallic=0.3, roughness=0.3)`;
