# dsh-quchen-search

给 DeepSeek Harness 注册一个 **零 key、零余额** 的 `web_search` provider，替掉需要账户余额的 DeepSeek Search API。

## 为什么需要它

DSH 的 `web_search` 工具背后是一个 provider 接缝（`ctx.web`）。默认在非 `deepseek` 模型路由上，seam 会选 **`deepseek-search-api`** —— 那是 DeepSeek 自己的搜索接口，要账户余额，**跟你的聊天模型用哪个 provider 完全无关**。

所以会出现这种怪事：聊天已经换成免费模型（Volcengine / QuChen 网关都不花钱），但一用 `web_search` 就报：

```
DeepSeek API error (HTTP 402): Insufficient Balance
```

本插件注册一个 id 为 `quchen-free` 的 provider，直接抓 Bing / 百度的公开结果页，把结果归一化成 seam 要的 `{ sources[], truncated }`。

## 实测

| 查询 | 引擎 | 耗时 | 结果 |
| --- | --- | --- | --- |
| `BilldDesk 远程桌面` | Bing | 554ms | 5 条，含官网/GitHub/知乎/CSDN |
| `pnpm workspace 配置` | Bing | 256ms | 5 条，含 pnpm.io/菜鸟教程/npm |
| `WebRTC H264 编码 硬件加速` | Bing | 245ms | 5 条 |

返回的 `url` 都是解掉 Bing `/ck/a?...&u=a1<base64>` 跳转壳后的真实地址，可直接引用。

## 安装

```bash
# 1. 建 junction（插件目录 → profile 的 node_modules）
# 2. 写进 profile 的 package.json dependencies + dsh.profile.bundles
# 3. 在 profile 的 cordis.patch.yml 里把 web 的 searchProvider 固定到 quchen-free
node install.mjs desktop
```

安装后 profile 的 `cordis.patch.yml` 会多出：

```yaml
- id: web
  name: "@deepseek-ai/dsh-web"
  config:
    searchProvider: quchen-free
```

**重启 DSH 生效。**

## 配置

`cordis.patch.yml` 的 insert 段：

```yaml
- insert:
    - id: quchen-search
      name: dsh-quchen-search
      config:
        engines: ['bing', 'baidu']   # 引擎优先级
        maxResults: 8                # 默认返回条数
        timeoutMs: 20000             # 单引擎超时
        verbose: false               # 是否打印每次搜索的引擎与条数
```

可用引擎：`bing`、`bing_global`、`baidu`、`baidu_mobile`。

## 设计约束

- `available()` **不发网络请求**：seam 会在很多时机调用它，联网会让 UI 卡顿
- 单引擎失败自动换下一个引擎，全失败才抛错（错误里带每个引擎的失败原因）
- `ready()` 恒为 true：本 provider 不需要任何凭证
- 尊重 `signal`：客户端取消时立刻 abort
- 结果不足 `maxResults` 时 `truncated=false`；超过则切片并置 true

## 验证

```bash
node test-provider.mjs     # 直接打真实搜索，含取消测试
```

## License

MIT
