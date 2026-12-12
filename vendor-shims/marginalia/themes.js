// Minimal theme utilities matching marginalia-engine/themes.
export function isDark(theme) {
  const bg = theme?.bg;
  if (!Array.isArray(bg) || bg.length < 3) return false;
  return (bg[0] * 0.299 + bg[1] * 0.587 + bg[2] * 0.114) < 128;
}
export function pageJob(theme, info, map) { return { theme, info, map }; }
export function pdfjsToPx(view, scale = 1) { return { view, scale }; }
export class Recolourer {
  async apply() { throw new Error('recolour unavailable'); }
  close() {}
}
