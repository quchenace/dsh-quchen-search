/**
 * 把 dsh-quchen-search 装进 DSH profile：
 *   1. package.json 加依赖 + 加进 bundles
 *   2. cordis.patch.yml 里把 web 的 searchProvider 固定到 quchen-free
 * 全部先备份，幂等。
 */
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const PROFILE = process.argv[2] || 'desktop'
const DSH_HOME = process.env.DSH_HOME?.trim() || join(homedir(), '.dsh')
const DIR = join(DSH_HOME, 'profiles', PROFILE)
const SRC = 'D:/QUCHENALL/QuChenDev/dsh-quchen-search'
const stamp = new Date().toISOString().replace(/[:.]/g, '-')
const BACKUP = join(DSH_HOME, 'quchenai', 'backup')

function backup(file) {
  if (!existsSync(file)) return null
  const target = join(BACKUP, `${file.split(/[\\/]/).pop()}.${stamp}.bak`)
  try { copyFileSync(file, target); return target } catch { return null }
}

/* 1. package.json */
const pkgFile = join(DIR, 'package.json')
const pkgBackup = backup(pkgFile)
const pkg = JSON.parse(readFileSync(pkgFile, 'utf8'))
pkg.dependencies = { ...(pkg.dependencies ?? {}), 'dsh-quchen-search': `link:${SRC}` }
pkg.dsh = pkg.dsh ?? {}
pkg.dsh.profile = pkg.dsh.profile ?? {}
const bundles = pkg.dsh.profile.bundles ?? []
if (!bundles.includes('dsh-quchen-search')) bundles.push('dsh-quchen-search')
pkg.dsh.profile.bundles = bundles
writeFileSync(pkgFile, JSON.stringify(pkg, null, 2) + '\n', 'utf8')
console.log('package.json 已更新，bundles:', bundles.join(', '))

/* 2. cordis.patch.yml：把 web 的 searchProvider 固定到 quchen-free */
const patchFile = join(DIR, 'cordis.patch.yml')
const patchBackup = backup(patchFile)
const text = existsSync(patchFile) ? readFileSync(patchFile, 'utf8') : '[]\n'
const lines = text.split(/\r?\n/)

/** 找 `${id}: web` 的配置块并确保 searchProvider 存在。 */
function ensureWebPin(lines) {
  const idx = lines.findIndex((l) => /^-\s*id:\s*web\s*$/.test(l))
  if (idx >= 0) {
    // 已有 web 条目：确保 config 下有 searchProvider
    const nameIdx = lines.findIndex((l, i) => i > idx && i < idx + 4 && /^ {2}name:/.test(l))
    const cfgIdx = lines.findIndex((l, i) => i > idx && i < idx + 6 && /^ {2}config:\s*$/.test(l))
    const spIdx = lines.findIndex((l, i) => i > idx && /^ {4}searchProvider:/.test(l))
    if (spIdx >= 0) {
      lines[spIdx] = '    searchProvider: quchen-free'
      return lines
    }
    if (cfgIdx >= 0) {
      lines.splice(cfgIdx + 1, 0, '    searchProvider: quchen-free')
      return lines
    }
    const insertAt = nameIdx >= 0 ? nameIdx + 1 : idx + 1
    lines.splice(insertAt, 0, '  config:', '    searchProvider: quchen-free')
    return lines
  }
  while (lines.length && lines[lines.length - 1] === '') lines.pop()
  lines.push(
    '',
    '# QuChen 免费搜索：固定 web_search 走本地抓取，不走需要余额的 DeepSeek 搜索 API',
    '- id: web',
    '  name: "@deepseek-ai/dsh-web"',
    '  config:',
    '    searchProvider: quchen-free',
    '',
  )
  return lines
}

const next = ensureWebPin(lines)
writeFileSync(patchFile, next.join('\n'), 'utf8')

console.log('\ncordis.patch.yml 已更新')
const webIdx = next.findIndex((l) => /^-\s*id:\s*web\s*$/.test(l))
console.log('web 段:', next.slice(webIdx, webIdx + 6).join(' | '))
console.log('备份:', patchBackup, pkgBackup)
