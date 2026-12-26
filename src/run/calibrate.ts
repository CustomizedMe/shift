/** Working out a headphone delay from strums played along to clicks. */
import { median } from '../engine/dsp';

/** The delay implied by strums played along to clicks, or null when they do not agree well enough. */
export function delayFrom(clicks: readonly number[], strums: readonly number[]): number | null {
  const gaps: number[] = [];
  for (const c of clicks) {
    let bestGap: number | null = null;
    for (const s of strums) {
      const g = s - c;
      if (g > -0.12 && g < 0.6 && (bestGap == null || Math.abs(g) < Math.abs(bestGap))) bestGap = g;
    }
    if (bestGap != null) gaps.push(bestGap);
  }
  if (gaps.length < 5) return null;
  const mid = median(gaps)!;
  const spread = median(gaps.map((g) => Math.abs(g - mid)))!;
  if (spread > 0.06) return null;
  return Math.max(0, Math.min(0.6, mid));
}
