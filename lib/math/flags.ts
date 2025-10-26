'server-only';

const truthyValues = new Set(['1', 'true', 'yes', 'on']);

export function isMathUIEnabled(): boolean {
  const rawValue = process.env.MATH_UI_ENABLED;

  if (!rawValue) {
    return false;
  }

  return truthyValues.has(rawValue.trim().toLowerCase());
}
