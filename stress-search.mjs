/** 稳定性压测：连续多次搜索，统计成功率与耗时。 */
const plugin = await import('file:///D:/QUCHENALL/QuChenDev/dsh-quchen-search/index.js')
let provider = null
plugin.apply({ web: { registerSearchProvider: (p) => { provider = p; return () => {} } }, effect: () => {} },
  { engines: ['bing_rss', 'bing', 'baidu'], maxResults: 6, timeoutMs: 20000 })

const QUERIES = [
  'BilldDesk 远程桌面',
  'pnpm workspace 配置',
  'WebRTC 硬件编码 H264',
  'Electron 开机自启',
  'DeepSeek V4.1 Flash',
  'RustDesk 与 ToDesk 对比',
  'Node.js fetch 超时设置',
  'Python 打包 exe',
  'Windows 服务 保活 实现',
  'TypeScript 泛型 约束',
]

let pass = 0, fail = 0
const times = []
for (const q of QUERIES) {
  const t0 = Date.now()
  try {
    const r = await provider.search({ query: q, maxResults: 5 })
    const ms = Date.now() - t0
    times.push(ms)
    pass++
    console.log('✅', String(ms).padStart(4) + 'ms', String(r.sources.length) + '条', q.padEnd(26), '→', r.sources[0]?.url?.slice(0, 46) ?? '')
  } catch (error) {
    fail++
    console.log('❌', q.padEnd(26), String(error?.message || error).slice(0, 90))
  }
}

const avg = times.length ? Math.round(times.reduce((a, b) => a + b, 0) / times.length) : 0
console.log(`\n成功率 ${pass}/${pass + fail}  平均 ${avg}ms  最快 ${Math.min(...times) || '-'}ms  最慢 ${Math.max(...times) || '-'}ms`)
