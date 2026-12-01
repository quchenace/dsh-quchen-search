/**
 * 用 GitHub Contents API 推送本仓库文件（github.com:443 不通时用）。
 * 用法: GH_TOKEN=xxx node push-api.mjs
 */
import { readFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const TOKEN = process.env.GH_TOKEN
if (!TOKEN) { console.error('缺少 GH_TOKEN'); process.exit(1) }
const OWNER = process.env.GH_OWNER || 'quchenace'
const REPO = process.env.GH_REPO || 'dsh-quchen-search'
const BRANCH = process.env.GH_BRANCH || 'main'
const MSG = process.env.GH_MSG || 'feat: QuChen 免费搜索 provider'
const ROOT = dirname(fileURLToPath(import.meta.url))
const API = `https://api.github.com/repos/${OWNER}/${REPO}/contents`
const HEAD = { authorization: `Bearer ${TOKEN}`, accept: 'application/vnd.github+json', 'user-agent': 'qai', 'content-type': 'application/json' }

const FILES = ['README.md', 'package.json', 'index.js', 'cordis.patch.yml', 'install.mjs', 'test-provider.mjs', 'fix-web-row.mjs', 'stress-search.mjs', 'push-api.mjs']

async function sha(path) {
  const res = await fetch(`${API}/${path}?ref=${BRANCH}`, { headers: HEAD })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`${path} ${res.status}`)
  return (await res.json()).sha
}

let ok = 0, fail = 0
for (const path of FILES) {
  const full = join(ROOT, path)
  if (!existsSync(full)) { console.log('SKIP', path); continue }
  const content = readFileSync(full).toString('base64')
  const existing = await sha(path)
  const res = await fetch(`${API}/${path}`, {
    method: 'PUT', headers: HEAD,
    body: JSON.stringify({ message: MSG, content, branch: BRANCH, ...existing ? { sha: existing } : {} }),
  })
  if (!res.ok) { console.log('FAIL', path, res.status, (await res.text()).slice(0, 120)); fail++; continue }
  console.log('OK  ', path, existing ? '(更新)' : '(新建)')
  ok++
}
console.log(`\n完成 ${ok} 成功 / ${fail} 失败 → https://github.com/${OWNER}/${REPO}`)
