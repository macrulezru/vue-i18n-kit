import { runMergeNs } from './merge-ns.js'

/** Write assembled split packages to flat `locales/<code>.json` files. */
export function runExportFlat(options: {
  dir?: string
  out?: string
  dry?: boolean
  noSort?: boolean
  cwd?: string
}): void {
  runMergeNs(options)
}
