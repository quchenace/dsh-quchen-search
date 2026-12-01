/** 用插件里的 provider 直接打真实搜索，验证 seam 契约实现正确。 */
const plugin = await import('file:///D:/QUCHENALL/QuChenDev/dsh-quchen-search/index.js')

let provider = null
const ctx = {
  web: { registerSearchProvider: (p) => { provider = p; return () => {} } },
  effect: (fn) => { fn() },
}
plugin.apply(ctx, { engines: ['bing_rss', 'bing', 'baidu'], maxResults: 6, timeoutMs: 20000, verbose: true })

if (!provider) { console.error('provider 未注册'); process.exit(1) }

console.log('id:', provider.id)
console.log('available():', provider.available())
console.log('ready():', await provider.ready())

const queries = ['BilldDesk 远程桌面', 'pnpm workspace 配置', 'RustDesk 对比 ToDesk']
for (const q of queries) {
  const t0 = Date.now()
  const r = await provider.search({ query: q, maxResults: 5 })
  console.log(`\n--- "${q}"  ${Date.now() - t0}ms  sources=${r.sources.length} truncated=${r.truncated}`)
  for (const s of r.sources) {
    console.log(`  ${s.title.slice(0, 56)}`)
    console.log(`    ${s.url.slice(0, 80)}`)
  }
}

// 取消测试
const ac = new AbortController()
ac.abort()
try {
  await provider.search({ query: 'test', maxResults: 3 }, ac.signal)
  console.log('\n取消测试: 未抛出（异常）')
} catch (error) {
  console.log('\n取消测试: 正确抛出 →', String(error?.message || error).slice(0, 50))
}
