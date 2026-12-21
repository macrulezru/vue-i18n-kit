/** Deep-merge base dictionary under project messages. Project values win. */
export function mergeMessages(
  base: Record<string, unknown>,
  project: Record<string, unknown>,
): Record<string, unknown> {
  const result: Record<string, unknown> = { ...base }
  for (const [key, value] of Object.entries(project)) {
    if (
      value !== null && typeof value === 'object' && !Array.isArray(value) &&
      result[key] !== null && typeof result[key] === 'object' && !Array.isArray(result[key])
    ) {
      result[key] = mergeMessages(result[key] as Record<string, unknown>, value as Record<string, unknown>)
    } else {
      result[key] = value
    }
  }
  return result
}
