import { existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync, unlinkSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { readConfig } from '../../config/index.js'
import { classifyNamespaceFile, isPlainObject, wrapNamespaceFile } from '../../utils/namespaceFormat.js'
import { resolveSplitDir } from '../../utils/dictionary.js'

function flattenKeys(obj: Record<string, unknown>, prefix = ''): Record<string, string> {
  const result: Record<string, string> = {}
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k
    if (v !== null && typeof v === 'object' && !Array.isArray(v))
      Object.assign(result, flattenKeys(v as Record<string, unknown>, full))
    else result[full] = v != null ? String(v) : ''
  }
  return result
}

export function runSplit(options: {
  dir?: string
  out?: string
  dry?: boolean
  keepExtra?: boolean
  cwd?: string
}): void {
  const cwd = options.cwd ?? process.cwd()
  const config = readConfig(cwd)
  const dir = options.dir ?? config?.localesDir ?? 'src/locales'
  const out = options.out ?? (config ? resolveSplitDir(cwd, config, dir).replace(cwd + '/', '') : `${dir}/split`)
  const dry = options.dry ?? false
  const keepExtra = options.keepExtra ?? false

  const absDir = resolve(cwd, dir)
  const absOut = resolve(cwd, out)

  if (!existsSync(absDir)) {
    console.error(`[split] Directory not found: ${dir}`)
    process.exit(1)
  }

  const files = readdirSync(absDir).filter(f => f.endsWith('.json'))
  if (files.length === 0) {
    console.error(`[split] No JSON files found in ${dir}`)
    process.exit(1)
  }

  let totalNs = 0
  let totalFiles = 0

  for (const file of files) {
    const code = file.replace(/\.json$/, '')
    const raw = JSON.parse(readFileSync(join(absDir, file), 'utf-8')) as Record<string, unknown>

    const namespaces = new Map<string, Record<string, unknown>>()
    for (const [topKey, value] of Object.entries(raw)) {
      if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
        namespaces.set(topKey, wrapNamespaceFile(topKey, value as Record<string, unknown>))
      } else {
        const root = namespaces.get('_root') ?? {}
        root[topKey] = value
        namespaces.set('_root', root)
      }
    }

    const localeOut = join(absOut, code)
    if (!dry) mkdirSync(localeOut, { recursive: true })

    const existing = existsSync(localeOut)
      ? readdirSync(localeOut).filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -5))
      : []

    for (const [ns, content] of namespaces) {
      const nsFile = join(localeOut, `${ns}.json`)
      const nsRel  = `${out}/${code}/${ns}.json`
      if (keepExtra && existsSync(nsFile)) {
        try {
          const current = JSON.parse(readFileSync(nsFile, 'utf-8')) as unknown
          const siblings = new Set(existing)
          if (isPlainObject(current) && classifyNamespaceFile(ns, current, siblings, config?.compositeNamespaces ?? []) === 'composite') {
            console.log(`  ○  keep composite ${nsRel}`)
            totalNs++
            continue
          }
        } catch { /* rewrite broken files */ }
      }
      if (dry) {
        const inner = ns === '_root' ? content : (content[ns] as Record<string, unknown>)
        console.log(`  [dry] would write ${nsRel}  (${Object.keys(flattenKeys(inner ?? content)).length} keys)`)
      } else {
        writeFileSync(nsFile, JSON.stringify(content, null, 2) + '\n', 'utf-8')
        console.log(`  ✓  ${nsRel}`)
      }
      totalNs++
    }

    if (!keepExtra && !dry) {
      for (const ns of existing) {
        if (!namespaces.has(ns)) {
          unlinkSync(join(localeOut, `${ns}.json`))
          console.log(`  –  removed extra ${out}/${code}/${ns}.json`)
        }
      }
    } else if (keepExtra) {
      for (const ns of existing) {
        if (!namespaces.has(ns)) console.log(`  ○  keep extra ${out}/${code}/${ns}.json`)
      }
    }

    totalFiles++
  }

  if (dry) {
    console.log(`\n[split] Dry run — ${totalFiles} locale(s), ${totalNs} namespace file(s) would be written.`)
  } else {
    console.log(`\n[split] Done — split ${totalFiles} locale(s) into ${totalNs} namespace file(s) → ${out}`)
  }
}
