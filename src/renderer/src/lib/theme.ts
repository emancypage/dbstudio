/**
 * Color at the given opacity (0–100). Works for hex values and theme variables
 * like `var(--c-teal)`, which can't take a hex alpha suffix.
 */
export function withAlpha(color: string, percent: number): string {
  return `color-mix(in srgb, ${color} ${percent}%, transparent)`
}
