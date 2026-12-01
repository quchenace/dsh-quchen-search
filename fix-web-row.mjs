/**
 * 修正 profile 里 web 行：patch 会整段替换 config，必须把 base 原有的键一起重述，
 * 否则 fetchProvider 被丢掉 → web_fetch 会变成「没有 fetch provider」而报错。
 */
import { existsSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const PROFILE = process.argv[2] || 'desktop'
const DSH_HOME = process.env.DSH_HOME?.trim() || join(homedir(), '.dsh')
const FILE = join(DSH_HOME, 'profiles', PROFILE, 'cordis.patch.yml')
const BACKUP = join(DSH_HOME, 'quchenai', 'backup')
const stamp = new Date().toISOString().replace(/[:.]/g, '-')

if (!existsSync(FILE)) { console.error('找不到', FILE); process.exit(1) }
copyFileSync(FILE, join(BACKUP, `cordis.patch.yml.${stamp}.bak`))

const lines = readFileSync(FILE, 'utf8').split(/\r?\n/)
const idx = lines.findIndex((l) => /^-\s*id:\s*web\s*$/.test(l))
if (idx < 0) { console.error('没有 web 行'); process.exit(1) }

// 找到该行所属的 config 块范围（缩进 4 的键）
let cfgIdx = -1
for (let i = idx + 1; i < Math.min(idx + 8, lines.length); i++) {
  if (/^ {2}config:\s*$/.test(lines[i])) { cfgIdx = i; break }
}
if (cfgIdx < 0) {
  // 没有 config 就补一个
  lines.splice(idx + 1, 0, '  config:', '    searchProvider: quchen-free', '    fetchProvider: http')
} else {
  let end = cfgIdx + 1
  while (end < lines.length && (/^ {4}/.test(lines[end]) || lines[end] === '')) {
    if (lines[end] === '' && end + 1 < lines.length && !/^ {4}/.test(lines[end + 1])) break
    end++
  }
  // 重述全部键：searchProvider 固定本地免费搜索，fetchProvider 保持 http
  lines.splice(cfgIdx, end - cfgIdx, '  config:', '    searchProvider: quchen-free', '    fetchProvider: http')
}

writeFileSync(FILE, lines.join('\n'), 'utf8')

const shown = lines.slice(idx, idx + 6)
console.log('web 行已修正：')
for (const l of shown) console.log('  ' + l)
console.log('\n备份目录:', BACKUP)
