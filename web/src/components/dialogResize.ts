export const DIALOG_MIN_HEIGHT = 40;
export const DIALOG_SIZE_STORAGE_KEY = "parallax.stage.dialogSize";

export function maxDialogHeight(viewportHeight: number): number {
  return Math.max(DIALOG_MIN_HEIGHT, Math.min(220, Math.round(viewportHeight * 0.3)));
}

export function clampDialogRatio(ratio: number): number {
  return Number.isNaN(ratio) ? 0 : Math.max(0, Math.min(1, ratio));
}

export function dialogHeightForRatio(ratio: number, viewportHeight: number): number {
  const range = maxDialogHeight(viewportHeight) - DIALOG_MIN_HEIGHT;
  return DIALOG_MIN_HEIGHT + range * clampDialogRatio(ratio);
}

export function dialogRatioForHeight(height: number, viewportHeight: number): number {
  const range = maxDialogHeight(viewportHeight) - DIALOG_MIN_HEIGHT;
  return range > 0 ? clampDialogRatio((height - DIALOG_MIN_HEIGHT) / range) : 0;
}

export function dialogScalesForRatio(ratio: number) {
  const progress = clampDialogRatio(ratio);
  return { bodyScale: 1 + 0.75 * progress, metaScale: 1 + 0.3 * progress };
}

export function stepDialogRatio(ratio: number, direction: -1 | 1): number {
  const next = clampDialogRatio(ratio) + direction * 0.1;
  return clampDialogRatio(Number(next.toFixed(10)));
}

export function parseDialogRatio(value: string | null): number {
  if (value === null) return 0;
  try {
    const ratio: unknown = JSON.parse(value);
    return typeof ratio === "number" && ratio >= 0 && ratio <= 1 ? ratio : 0;
  } catch {
    return 0;
  }
}
