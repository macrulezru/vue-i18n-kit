/**
 * Canonical namespace-file format for split dictionaries.
 *
 * Regular package `nav.json`:
 *   { "nav": { "constructor": "…" } }
 *
 * Composite package `chrome.json` (several top-level keys):
 *   { "app": { … }, "nav": { … } }
 *
 * `_root.json` holds scalar keys that lived at the root of a flat dictionary.
 *
 * 0.5.0 wrote the inner object without a wrapper. Readers in 0.5.1 still
 * accept that legacy shape and wrap it under the file name.
 */

export type NamespaceFileKind = 'root' | 'wrapped' | 'composite' | 'legacy'

export interface NamespaceFormatIssue {
  file: string
  namespace: string
  message: string
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function classifyNamespaceFile(
  namespace: string,
  data: unknown,
  siblingNames: Iterable<string> = [],
  compositeNamespaces: string[] = [],
): NamespaceFileKind {
  if (namespace === '_root') return 'root'
  if (!isPlainObject(data)) return 'legacy'

  const keys = Object.keys(data)
  if (keys.length === 1 && keys[0] === namespace && isPlainObject(data[namespace])) {
    return 'wrapped'
  }

  if (compositeNamespaces.includes(namespace)) return 'composite'

  const siblings = siblingNames instanceof Set ? siblingNames : new Set(siblingNames)
  if (keys.some((key) => siblings.has(key))) return 'composite'

  // chrome-like: several object-valued top-level keys, none named after the file
  if (keys.length > 1 && keys.every((key) => isPlainObject(data[key]))) return 'composite'

  return 'legacy'
}

/**
 * Turns a namespace file into messages that can be merged into the locale root.
 * Wrapped and composite files are returned as-is. Legacy 0.5.0 inner objects
 * are wrapped under the package id so `t('nav.constructor')` keeps working.
 */
export function normalizeNamespaceMessages(
  namespace: string,
  data: unknown,
  siblingNames: Iterable<string> = [],
  compositeNamespaces: string[] = [],
): Record<string, unknown> {
  if (!isPlainObject(data)) return {}
  const kind = classifyNamespaceFile(namespace, data, siblingNames, compositeNamespaces)
  if (kind === 'legacy') return { [namespace]: data }
  return data
}

export function inspectNamespaceFile(
  file: string,
  namespace: string,
  data: unknown,
  siblingNames: Iterable<string> = [],
  compositeNamespaces: string[] = [],
): NamespaceFormatIssue[] {
  const issues: NamespaceFormatIssue[] = []
  if (!isPlainObject(data)) {
    issues.push({
      file,
      namespace,
      message: `Package "${namespace}" must be a JSON object`,
    })
    return issues
  }

  const kind = classifyNamespaceFile(namespace, data, siblingNames, compositeNamespaces)
  if (kind === 'legacy') {
    issues.push({
      file,
      namespace,
      message: `Package "${namespace}" uses the 0.5.0 inner format. Wrap the contents as { "${namespace}": { … } }`,
    })
  }
  if (kind === 'wrapped') {
    const inner = data[namespace]
    if (!isPlainObject(inner)) {
      issues.push({
        file,
        namespace,
        message: `Package "${namespace}" wrapper must contain an object`,
      })
    }
  }
  return issues
}

/** Wrap a regular package for writing. Composite and `_root` stay unwrapped. */
export function wrapNamespaceFile(
  namespace: string,
  inner: Record<string, unknown>,
): Record<string, unknown> {
  if (namespace === '_root') return inner
  return { [namespace]: inner }
}

export function flattenMessageKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  const keys: string[] = []
  for (const [key, value] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${key}` : key
    if (isPlainObject(value)) keys.push(...flattenMessageKeys(value, full))
    else keys.push(full)
  }
  return keys
}

export function getNestedValue(obj: Record<string, unknown>, path: string): unknown {
  const parts = path.split('.')
  let current: unknown = obj
  for (const part of parts) {
    if (!isPlainObject(current)) return undefined
    current = current[part]
  }
  return current
}

export function setNestedValue(obj: Record<string, unknown>, path: string, value: unknown): void {
  const parts = path.split('.')
  let current = obj
  for (let i = 0; i < parts.length - 1; i++) {
    const part = parts[i]
    if (!isPlainObject(current[part])) current[part] = {}
    current = current[part] as Record<string, unknown>
  }
  current[parts[parts.length - 1]] = value
}

export function deleteNestedKey(obj: Record<string, unknown>, path: string): void {
  const parts = path.split('.')
  let current = obj
  for (let i = 0; i < parts.length - 1; i++) {
    if (!isPlainObject(current[parts[i]])) return
    current = current[parts[i]] as Record<string, unknown>
  }
  delete current[parts[parts.length - 1]]
}

export function hasNestedKey(obj: Record<string, unknown>, path: string): boolean {
  const parts = path.split('.')
  let current: unknown = obj
  for (const part of parts) {
    if (!isPlainObject(current) || !(part in current)) return false
    current = current[part]
  }
  return true
}

export interface ScalarCollision {
  path: string
  packages: [string, string]
}

/**
 * Deep-merge `incoming` into `base`. Later scalars replace earlier ones.
 * Colliding scalar paths are reported so the runtime can warn in development.
 */
export function mergeMessagesWithCollisions(
  base: Record<string, unknown>,
  incoming: Record<string, unknown>,
  incomingPackage: string,
  ownerByPath: Map<string, string>,
  prefix = '',
): { merged: Record<string, unknown>; collisions: ScalarCollision[] } {
  const merged: Record<string, unknown> = { ...base }
  const collisions: ScalarCollision[] = []

  for (const [key, value] of Object.entries(incoming)) {
    const path = prefix ? `${prefix}.${key}` : key
    const existing = merged[key]
    if (isPlainObject(value) && isPlainObject(existing)) {
      const nested = mergeMessagesWithCollisions(
        existing,
        value,
        incomingPackage,
        ownerByPath,
        path,
      )
      merged[key] = nested.merged
      collisions.push(...nested.collisions)
      continue
    }

    if (existing !== undefined && !isPlainObject(existing) && !isPlainObject(value)) {
      const previous = ownerByPath.get(path)
      if (previous && previous !== incomingPackage) {
        collisions.push({ path, packages: [previous, incomingPackage] })
      }
    }

    merged[key] = value
    if (!isPlainObject(value)) ownerByPath.set(path, incomingPackage)
    else recordObjectOwners(value, incomingPackage, ownerByPath, path)
  }

  return { merged, collisions }
}

function recordObjectOwners(
  obj: Record<string, unknown>,
  pkg: string,
  ownerByPath: Map<string, string>,
  prefix: string,
): void {
  for (const [key, value] of Object.entries(obj)) {
    const path = `${prefix}.${key}`
    if (isPlainObject(value)) recordObjectOwners(value, pkg, ownerByPath, path)
    else ownerByPath.set(path, pkg)
  }
}

export function isDevEnv(): boolean {
  try {
    const env = (import.meta as { env?: { DEV?: boolean; MODE?: string } }).env
    if (env && typeof env.DEV === 'boolean') return env.DEV
  } catch {
    // import.meta.env is unavailable in some Node builds
  }
  if (typeof process !== 'undefined' && process.env && process.env.NODE_ENV === 'production') {
    return false
  }
  return true
}
