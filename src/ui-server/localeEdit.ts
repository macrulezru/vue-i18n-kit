import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'

export function deepMergeBase(
  base: Record<string, unknown>,
  project: Record<string, unknown>,
): Record<string, unknown> {
  const result: Record<string, unknown> = { ...base }
  for (const [k, v] of Object.entries(project)) {
    if (
      v !== null && typeof v === 'object' && !Array.isArray(v) &&
      result[k] !== null && typeof result[k] === 'object' && !Array.isArray(result[k])
    ) {
      result[k] = deepMergeBase(result[k] as Record<string, unknown>, v as Record<string, unknown>)
    } else {
      result[k] = v
    }
  }
  return result
}

export function flattenLocale(obj: Record<string, unknown>, prefix = ''): Record<string, string> {
  const result: Record<string, string> = {}
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k
    if (v !== null && typeof v === 'object' && !Array.isArray(v))
      Object.assign(result, flattenLocale(v as Record<string, unknown>, full))
    else result[full] = v != null ? String(v) : ''
  }
  return result
}

export function setLocaleValue(obj: Record<string, unknown>, path: string, value: string): void {
  const parts = path.split('.')
  let cur = obj
  for (let i = 0; i < parts.length - 1; i++) {
    if (typeof cur[parts[i]] !== 'object' || cur[parts[i]] === null) cur[parts[i]] = {}
    cur = cur[parts[i]] as Record<string, unknown>
  }
  cur[parts[parts.length - 1]] = value
}

export function localeRevision(path: string): string {
  if (!existsSync(path)) return 'missing'
  return createHash('sha1').update(readFileSync(path)).digest('hex').slice(0, 12)
}

function hasPath(obj: Record<string, unknown>, path: string): boolean {
  const parts = path.split('.')
  let cur: unknown = obj
  for (const part of parts) {
    if (typeof cur !== 'object' || cur === null || !(part in (cur as Record<string, unknown>))) return false
    cur = (cur as Record<string, unknown>)[part]
  }
  return true
}

/**
 * Drop keys that only exist because the editor received a merged base dictionary.
 * A key stays when the project file already had it, or when its value differs from the base.
 */
export function stripInheritedKeys(
  incoming: Record<string, unknown>,
  base: Record<string, unknown>,
  project: Record<string, unknown>,
): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(incoming)) {
    const baseValue = base[key]
    const projectValue = project[key]
    const incomingIsObject = value !== null && typeof value === 'object' && !Array.isArray(value)
    const baseIsObject = baseValue !== null && typeof baseValue === 'object' && !Array.isArray(baseValue)

    if (incomingIsObject && baseIsObject) {
      const nestedProject = projectValue !== null && typeof projectValue === 'object' && !Array.isArray(projectValue)
        ? projectValue as Record<string, unknown>
        : {}
      const nested = stripInheritedKeys(
        value as Record<string, unknown>,
        baseValue as Record<string, unknown>,
        nestedProject,
      )
      if (Object.keys(nested).length > 0 || hasPath(project, key)) result[key] = nested
      continue
    }

    const projectHasKey = hasPath(project, key)
    const sameAsBase = baseValue !== undefined && String(baseValue) === String(value)
    if (!projectHasKey && sameAsBase) continue
    result[key] = value
  }
  return result
}

export function inheritedKeys(
  base: Record<string, unknown>,
  project: Record<string, unknown>,
): string[] {
  const baseFlat = flattenLocale(base)
  return Object.keys(baseFlat).filter((key) => !hasPath(project, key)).sort()
}
