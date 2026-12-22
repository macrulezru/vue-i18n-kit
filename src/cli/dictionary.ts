import { readConfig } from '../config/index.js'
import {
  readDictionary,
  resolveDictionaryConfig,
  type DictionaryReadResult,
  type ResolvedDictionaryConfig,
} from '../utils/dictionary.js'
import type { I18nKitConfig } from '../config/schema.js'

export function loadCliDictionary(cwd = process.cwd()): {
  config: I18nKitConfig | null
  resolved: ResolvedDictionaryConfig
  dictionary: DictionaryReadResult
} {
  const config = readConfig(cwd)
  const resolved = resolveDictionaryConfig(cwd, config)
  const dictionary = readDictionary(cwd, config)
  return { config, resolved, dictionary }
}
