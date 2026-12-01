/**
 * dsh-quchen-search —— 给 DeepSeek Harness 注册一个「零 key、零余额」的网页搜索 provider。
 *
 * 为什么需要它：
 *   DSH 的 web_search 工具背后是一个 provider 接缝（ctx.web）。默认在非 deepseek 路由上
 *   会选 `deepseek-search-api` —— 那是 DeepSeek 自己的搜索接口，要账户余额，跟聊天模型
 *   用的是哪个 provider 完全无关。所以就算聊天已经换成免费模型，web_search 照样 402。
 *
 * 做法：注册一个 id 为 quchen-free 的搜索 provider，抓 Bing / 百度的公开结果页，
 * 归一化成 seam 要求的 { content?, sources[], truncated }。
 *
 * 设计约束（都踩过坑）：
 *   - available() 必须不发网络请求（seam 会在很多时机调用它）
 *   - 单引擎失败要换下一个，全失败才抛错
 *   - 结果里必须给真实 URL（Bing 的 /ck/a 跳转壳要解 base64 还原）
 */

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'

export const name = 'quchen-search'
export const inject = ['web']

const PROVIDER_ID = 'quchen-free'

/* ----------------------------- HTML 工具 ----------------------------- */

function decodeEntities(text) {
  return String(text ?? '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&ensp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
}

function stripTags(html) {
  return decodeEntities(String(html ?? '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim()
}

/** Bing 跳转壳 https://www.bing.com/ck/a?...&u=a1<base64url> → 真实 URL。 */
function unwrapBingUrl(url) {
  try {
    const u = new URL(url)
    if (!/bing\.com$/i.test(u.hostname) || !u.pathname.startsWith('/ck/')) return url
    const raw = u.searchParams.get('u')
    if (!raw) return url
    const b64 = raw.replace(/^a1/, '')
    const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4)
    const decoded = Buffer.from(padded.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')
    return /^https?:\/\//i.test(decoded) ? decoded : url
  } catch { return url }
}

/* ------------------------------ 解析器 ------------------------------ */

/**
 * Bing RSS 解析（首选通道）。
 * RSS 是最稳的：结构固定、有真实 URL、带摘要和发布时间，且不依赖页面的 CSS 类名。
 * 返回 XML 里 <item> 的集合，字段映射到 seam 的 sources。
 */
function parseBingRss(xml, limit) {
  const out = []
  for (const block of xml.split(/<item>/).slice(1)) {
    const title = extractTag(block, 'title')
    const link = extractTag(block, 'link')
    if (!link || !/^https?:\/\//i.test(link)) continue
    const description = extractTag(block, 'description')
    const pubDate = extractTag(block, 'pubDate')
    const publishedAt = pubDate ? toIso(pubDate) : undefined
    out.push({
      url: link,
      title: title || link,
      snippet: description.slice(0, 400),
      ...publishedAt ? { publishedAt } : {},
    })
    if (out.length >= limit) break
  }
  return out
}

/** 取 XML 标签内容，兼容 CDATA 与实体。 */
function extractTag(block, tag) {
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i')
  const m = re.exec(block)
  if (!m) return ''
  return decodeEntities(
    m[1].replace(/^<![CDATA[\s\S]*?]]>$/, (s) => s.replace(/^<![CDATA[|]]>$/g, ''))
      .replace(/<![CDATA[|]]>/g, ''),
  ).replace(/\s+/g, ' ').trim()
}

/** RSS 的 RFC-822 时间 → ISO-8601；解析失败就不带这个字段（宁缺勿造）。 */
function toIso(raw) {
  const t = Date.parse(raw)
  return Number.isFinite(t) ? new Date(t).toISOString() : undefined
}

function parseBing(html, limit) {
  const out = []
  for (const block of html.split(/<li class="b_algo"/).slice(1)) {
    const titleMatch = /<h2[^>]*>\s*<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/.exec(block)
    if (!titleMatch) continue
    const url = unwrapBingUrl(decodeEntities(titleMatch[1]))
    if (!/^https?:\/\//i.test(url)) continue
    const title = stripTags(titleMatch[2])
    const snippetMatch = /<p[^>]*class="[^"]*b_lineclamp[^"]*"[^>]*>([\s\S]*?)<\/p>/.exec(block)
      ?? /<p[^>]*>([\s\S]{20,}?)<\/p>/.exec(block)
    out.push({ url, title: title || url, snippet: snippetMatch ? stripTags(snippetMatch[1]).slice(0, 400) : '' })
    if (out.length >= limit) break
  }
  return out
}

function parseBaidu(html, limit) {
  const out = []
  for (const block of html.split(/<div[^>]+class="[^"]*result[^"]*"/).slice(1)) {
    const titleMatch = /<h3[^>]*>[\s\S]*?<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/.exec(block)
    if (!titleMatch) continue
    const url = decodeEntities(titleMatch[1])
    if (!/^https?:\/\//i.test(url)) continue
    const title = stripTags(titleMatch[2])
    const snippetMatch = /<span[^>]+class="[^"]*content-right[^"]*"[^>]*>([\s\S]*?)<\/span>/.exec(block)
      ?? /<div[^>]+class="[^"]*c-abstract[^"]*"[^>]*>([\s\S]*?)<\/div>/.exec(block)
    out.push({ url, title: title || url, snippet: snippetMatch ? stripTags(snippetMatch[1]).slice(0, 400) : '' })
    if (out.length >= limit) break
  }
  return out
}

/** 结构变化时的兜底：抓页面里所有带标题的外链，过滤掉搜索引擎自身域名。 */
function parseGeneric(html, limit) {
  const out = []
  const seen = new Set()
  const re = /<a[^>]+href="(https?:\/\/[^"]+)"[^>]*>([^<]{8,})</g
  for (const m of html.matchAll(re)) {
    const url = decodeEntities(m[1])
    const title = stripTags(m[2])
    if (!title || seen.has(url)) continue
    if (/bing\.com|baidu\.com|microsoft\.com|so\.com|sogou/i.test(url)) continue
    seen.add(url)
    out.push({ url, title, snippet: '' })
    if (out.length >= limit) break
  }
  return out
}

/* ------------------------------ 引擎表 ------------------------------ */

const ENGINES = {
  // 首选：RSS 通道，结构固定、有真实 URL、带摘要与时间，最不容易被页面改版打挂
  bing_rss: {
    label: 'Bing RSS',
    url: (q) => `https://www.bing.com/search?q=${encodeURIComponent(q)}&format=rss&count=20`,
    accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
    parse: parseBingRss,
    format: 'xml',
  },
  bing: {
    label: 'Bing',
    url: (q) => `https://www.bing.com/search?q=${encodeURIComponent(q)}&setlang=zh-CN`,
    parse: parseBing,
  },
  bing_global: {
    label: 'Bing Global',
    url: (q) => `https://www.bing.com/search?q=${encodeURIComponent(q)}&setlang=en`,
    parse: parseBing,
  },
  baidu: {
    label: '百度',
    url: (q) => `https://www.baidu.com/s?wd=${encodeURIComponent(q)}&rn=10`,
    parse: parseBaidu,
  },
  baidu_mobile: {
    label: '百度移动版',
    url: (q) => `https://m.baidu.com/s?word=${encodeURIComponent(q)}`,
    parse: parseBaidu,
  },
}

async function fetchHtml(url, timeoutMs, signal, accept = 'text/html,application/xhtml+xml') {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort('engine-timeout'), timeoutMs)
  const onAbort = () => controller.abort('client')
  if (signal) {
    if (signal.aborted) controller.abort('client')
    else signal.addEventListener('abort', onAbort, { once: true })
  }
  try {
    const res = await fetch(url, {
      headers: {
        'user-agent': UA,
        'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8',
        accept,
      },
      signal: controller.signal,
      redirect: 'follow',
    })
    return { status: res.status, text: await res.text() }
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener?.('abort', onAbort)
  }
}

/* ------------------------------ 插件本体 ------------------------------ */

export function apply(ctx, config = {}) {
  const engineOrder = Array.isArray(config.engines) && config.engines.length
    ? config.engines
    : ['bing_rss', 'bing', 'baidu']
  const defaultMax = Number(config.maxResults) || 8
  const timeoutMs = Number(config.timeoutMs) || 20000
  const verbose = config.verbose === true

  const provider = {
    id: PROVIDER_ID,
    title: 'QuChen 免费搜索（Bing/百度，无需 key）',
    description: {
      en: 'Free web search: scrapes public Bing/Baidu result pages. No API key, no balance required.',
      'zh-hans': '免费网页搜索：抓取 Bing/百度公开结果页，不需要任何 API key 或账户余额。',
    },
    /** seam 会在很多时机调用它，必须不发网络请求。 */
    available() { return true },
    /** 不需要凭证，永远就绪。 */
    async ready() { return true },

    async search(request, signal) {
      const query = String(request?.query ?? '').trim()
      if (!query) throw new Error('web search: query 不能为空')
      const limit = Math.min(Number(request?.maxResults) || defaultMax, 20)
      const attempts = []

      for (const key of engineOrder) {
        const engine = ENGINES[key]
        if (!engine) { attempts.push(`${key} 未定义`); continue }
        if (signal?.aborted) throw new Error('web search 已取消')
        try {
          const { status, text } = await fetchHtml(engine.url(query), timeoutMs, signal, engine.accept)
          let sources = engine.parse(text, limit)
          if (!sources.length && engine.format !== 'xml') sources = parseGeneric(text, limit)
          if (sources.length) {
            if (verbose) console.log(`[quchen-search] ${engine.label} "${query}" → ${sources.length} 条`)
            return { sources: sources.slice(0, limit), truncated: sources.length > limit }
          }
          attempts.push(`${engine.label} 无结果(${status})`)
        } catch (error) {
          attempts.push(`${engine.label} 失败(${String(error?.message || error).slice(0, 40)})`)
        }
      }

      throw new Error(`所有免费搜索引擎都不可用：${attempts.join('；')}`)
    },
  }

  const dispose = ctx.web.registerSearchProvider(provider)
  if (typeof ctx.effect === 'function') {
    ctx.effect(() => () => { try { dispose() } catch { /* 忽略 */ } }, 'quchen-search: provider')
  }
  console.log(`[quchen-search] 已注册免费搜索 provider "${PROVIDER_ID}"，引擎顺序 ${engineOrder.join(' → ')}`)
}
