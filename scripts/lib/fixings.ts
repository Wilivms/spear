import { gaussian, mulberry32, YEAR_SECONDS } from "../../agents/src/pricer.js";

export function simulatePath(initialLevel: bigint, strikeDate: number, dates: number[], vol: number, timeScale: number, seed: number) {
  const normal = gaussian(mulberry32(seed));
  let level = Number(initialLevel);
  let previous = strikeDate;
  const path: Record<string, string> = {};
  for (const date of [...new Set(dates)].sort((a, b) => a - b)) {
    const dt = ((date - previous) * timeScale) / YEAR_SECONDS;
    previous = date;
    level *= Math.exp(-0.5 * vol * vol * dt + vol * Math.sqrt(dt) * normal());
    path[date] = BigInt(Math.round(level)).toString();
  }
  return path;
}
