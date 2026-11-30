import { validBackup } from '../utils/finance.js'

export const storageKey = 'minha-gestao-vue-v1'
export const legacyKey = 'minha-gestao-v1'

export function emptyState() {
  return { version: 1, entries: [], rules: [], issues: [], investments: { cdi: 13.65, emergency: 0, house: 0 }, investmentsConfigured: false }
}

function validIssues(issues) {
  return Array.isArray(issues) && issues.every(row=>Array.isArray(row) && row.length===4
    && Number.isInteger(row[0]) && row[0]>=1900 && row[0]<=2199
    && Number.isInteger(row[1]) && row[1]>=1 && row[1]<=12
    && typeof row[2]==='string' && typeof row[3]==='string')
}

function checked(data) {
  if (!validBackup(data) || (data.issues != null && !validIssues(data.issues))) {
    throw new Error('O arquivo não contém um backup válido do Minha Gestão.')
  }
  return data
}

export function availableLegacy(storage = globalThis.localStorage) {
  return storage.getItem(storageKey) !== null || storage.getItem(legacyKey) !== null
}

export function loadLegacy(storage = globalThis.localStorage) {
  const data = storage.getItem(storageKey) ?? storage.getItem(legacyKey)
  if (data === null) throw new Error('Nenhum armazenamento original está acessível nesta origem.')
  return checked(JSON.parse(data))
}

export function parseImport(text) {
  const content=text.replace(/^\uFEFF/,'').trim()
  // A exportação bruta antiga é uma atribuição com JSON. O conteúdo nunca é executado.
  const raw=content.match(/^window\.FINANCAS_BASE\s*=\s*([\s\S]+);\s*$/)
  if (raw) {
    const parsed=JSON.parse(raw[1])
    return { data:checked({version:1,entries:parsed.entries,rules:[],issues:parsed.issues}), historyOnly:true }
  }
  return { data:checked(JSON.parse(content)), historyOnly:false }
}

export function backupFile(state) {
  return new Blob([JSON.stringify(checked(state),null,2)],{type:'application/json'})
}
