# CC98 低调浏览（VSCode 扩展）

把 CC98 论坛映射成 VSCode 里的只读 Markdown 文档：帖子列表是一份缩进索引，帖子正文是一篇正文连贯、元信息藏在 HTML 注释里的文档。回复走侧边栏，赞 / 踩 / 引用走 CodeLens 或快捷键。

思路来自同作者的油猴脚本 [CC98 摸鱼模式](https://greasyfork.org/zh-CN/scripts/585813)（把网页伪装成 WPS 表格）。区别在于：油猴脚本是把真实页面藏起来再代理点击，扩展里没有这层 DOM 可用，所以全部改走 CC98 官方 API。

## 效果

帖子正文：

```markdown
# 【机械电子】未来出路和就业前景
<!-- board=学习天地 author=拔剑起蓬莱 replies=13 views=580 last=23:02 -->

<!-- #1 拔剑起蓬莱 2026-07-24 11:31 op edited=2026-07-24 11:32 -->
家里弟弟被长春工业大学的机械电子工程专业录取了。未来有读研的打算。
想问下这个专业毕业后可以做机器人相关的吗，未来就业方向怎么样？

<!-- #2 Fizzy 2026-07-24 11:54 -->
> **以下是引用1楼：用户拔剑起蓬莱的发言：>>查看原帖<<**
> 家里弟弟被长春工业大学的机械电子工程专业录取了。

机器人机械相关要求挺高的，而且这个盘子目前来讲并没有很大。

<!-- 第 1 / 2 页 · 下一页 -->
```

列表页：

```markdown
# 学习天地
<!-- 今日 120 · 主题 160792 -->

- 【机械电子】未来出路和就业前景
  拔剑起蓬莱 · 13 回复 · 580 浏览 · 最后 拔剑起蓬莱 23:02
- 求 agent 入门项目推荐
  小仙女本女 · 10 回复 · 724 浏览 · 最后 藽木 21:49

<!-- 第 1 / 8040 页 · 下一页 -->
```

正文里看不到任何 URL：帖子标题、版面名、翻页、引用块里的「查看原帖」都由 `DocumentLinkProvider` 标成可点击范围，**Ctrl + 单击**（macOS 是 Cmd）跳转。

## 安装

### 开发调试

```bash
npm install
```

用 VSCode 打开本目录，按 <kbd>F5</kbd> 启动「扩展开发宿主」窗口。改完代码在宿主窗口按 <kbd>Ctrl+R</kbd> 重载。想边改边编译再开一个 `npm run watch`。

### 打包成 .vsix 自用

```bash
npm run vsix      # 构建 + 产出 cc98-quiet-reader-<version>.vsix
```

> `vsce package` 自己**不做构建**，只会打包磁盘上现存的 `dist/extension.js`。所以 `vsix` 脚本里显式先跑构建，`package.json` 里也挂了 `vscode:prepublish`。别直接调 `npx vsce package` —— 那样很可能把上一次的产物打进去，而 `tsc --noEmit` 和单元测试都发现不了（前者不产出文件，后者跑的是另一份 bundle）。`npm test` 里有一条检查专门盯这个。

装法二选一：

```bash
code --install-extension cc98-quiet-reader-0.1.0.vsix
```

或者在 VSCode 里 <kbd>Ctrl+Shift+X</kbd> → 右上角 `...` → **从 VSIX 安装**。

Cursor / VSCodium / Windsurf 同理，把 `code` 换成对应的 CLI（`cursor` / `codium`）。

## 使用

命令面板搜 `CC98`：

| 命令 | 说明 |
| --- | --- |
| `CC98: 登录` | 用户名 + 密码换取令牌。密码只用于这一次请求，本地只存 refresh token（VSCode SecretStorage） |
| `CC98: 打开热门` / `打开版面列表` / `打开关注` / `打开精选` / `打开收藏` | 入口页 |
| `CC98: 跳转到帖子或版面` | 输入帖子号、`b459` 或任意 CC98 链接 |
| `CC98: 关闭全部` | 关掉所有相关标签并收起侧边栏 |
| `CC98: 切换图片显示` | 见下面的[图片](#图片) |
| `CC98: 在侧边打开预览` | 开内置 Markdown 预览，图片只在这里看得到 |
| `CC98: 设置 webvpn 凭据` | 见下面的 [webvpn](#webvpn) |
| `CC98: 连接自检` | 依次打通登录中心、版面、十大、热榜，结果写进日志 |
| `CC98: 显示日志` | 打开输出面板，里面有每次请求的方法、路径、状态码。出问题先看这里 |

侧边栏挂在**资源管理器**里（不是单独的活动栏图标），四个小节：文档目录、批注（回复框）、提醒、收藏。不记录本地浏览历史。

### 快捷键

沿用油猴脚本的 Alt+Shift 系。除「关闭全部」外都只在 CC98 文档聚焦时生效。

| 快捷键 | 动作 |
| --- | --- |
| `Alt+Shift+Enter` | 打开光标处的链接（Ctrl+点击的兜底） |
| `Alt+Shift+[` / `]` | 后退 / 前进 |
| `Alt+Shift+,` / `.` | 上一页 / 下一页 |
| `Alt+Shift+R` | 刷新 |
| `Alt+Shift+L` / `K` | 赞 / 踩（光标所在楼层，再按一次取消） |
| `Alt+Shift+Q` | 引用本楼到回复框 |
| `Alt+Shift+W` | 跳到回复框 |
| `Alt+Shift+H` | 关闭全部 |

回复框里 `Ctrl+Enter` 提交。

## 图片

`Alt+Shift+I` 切换有图 / 无图，`Alt+Shift+V` 在侧边开预览。

只读的 Markdown **源码视图不渲染图片**，所以有图模式要配合预览看。这也意味着无图模式（默认）是天然低调的：图片位置只留一个 `[图片]` 占位。

值得说明的是，网页端图片是随滚动懒加载的，扩展这边不受影响——走的是 API，帖子正文里图片就是现成的绝对地址（`https://file.cc98.org/v4-upload/...`），一次全拿到，不需要模拟滚动。

## webvpn

把 `cc98.webvpn.enabled` 打开，API、登录中心、站点地址、以及帖子里的图片地址都会自动改写成 webvpn 形式。

前缀是算出来的，不用手填。webvpn 把目标主机名用 AES-128-CFB 加密后放进路径，key 和 iv 都是字面量 `wrdvpnisthebest!`，URL 里那段固定的 `77726476706e69737468656265737421` 正是 iv 的 hex：

```
https://webvpn.zju.edu.cn/https/<hex(iv)><hex(enc(主机名))>/topic/6583815/2
                                77726476706e69737468656265737421e7e056d22433310830079bab   ← www.cc98.org
```

这一点很关键：`api.cc98.org`、`openid.cc98.org`、`file.cc98.org` 各自的前缀都不一样，手工配置根本配不过来。单元测试用你给的那个真实 URL 做基准，校验 `www.cc98.org` 能算出同样的值。

还需要执行一次 **`CC98: 设置 webvpn 凭据`**，把浏览器里 webvpn.zju.edu.cn 的 Cookie 整行粘进来——扩展没法替你走统一身份认证。凭据存在 SecretStorage，不会写进 `settings.json`。

> ⚠️ 我没有 ZJU webvpn 账号，**这条链路只验证到了地址改写这一层**（加密算法对着真实 URL 校验过），Cookie 转发和 webvpn 是否放行 `api.cc98.org` 这两点没能实测。如果不通，执行 `CC98: 连接自检`，日志里会写清楚是哪一步、什么状态码。

## 配置

| 配置项 | 默认值 | 说明 |
| --- | --- | --- |
| `cc98.webvpn.enabled` | `false` | 通过 ZJU webvpn 访问，地址前缀自动计算 |
| `cc98.webvpn.baseUrl` | `https://webvpn.zju.edu.cn` | webvpn 站点地址 |
| `cc98.apiBaseUrl` | `https://api.cc98.org` | 接口地址。走别的代理时改这里 |
| `cc98.openIdBaseUrl` | `https://openid.cc98.org` | 登录中心 |
| `cc98.autoDetectEndpoints` | `true` | 启动时读 `/static/config.json` 校正上面两个地址，失败静默回退 |
| `cc98.fileNameTemplate.topic` | `notes/note-{topicId}.md` | 标签页文件名。想要可读性改成 `notes/{title}.md` |
| `cc98.fileNameTemplate.list` | `notes/index-{listId}.md` | 同上，列表页 |
| `cc98.postActions` | `codelens` | 赞踩入口形式：`codelens` / `hover`（最不显眼）/ `none`（只留快捷键） |
| `cc98.showImages` | `false` | 关闭时图片渲染成 `[图片]` |
| `cc98.replyContentType` | `markdown` | 发送回复的正文格式，可切 `ubb` |
| `cc98.restoreTabsOnStartup` | `false` | 默认在启动时静默关掉上次遗留的标签 |
| `cc98.listPageSize` / `cc98.postPageSize` | `20` / `10` | 每页条数，上限 20（CC98 接口硬限制） |

## 发布

三条路，按「越往下越省事」排列。

### 1. GitHub Releases（推荐，和油猴脚本一个路子）

不需要任何账号审核，改个版本号就能发：

```bash
npm version patch          # 或 minor / major，会自动打 git tag
npm run package && npm run vsix
gh release create v0.1.1 cc98-quiet-reader-0.1.1.vsix --notes-file CHANGELOG.md
```

用户下载 `.vsix` 后 `code --install-extension` 即可。缺点是没有自动更新。

### 2. VS Code Marketplace

一次性准备：

1. 用 Microsoft 账号登录 <https://dev.azure.com>，建一个组织。
2. 右上角头像 → **Personal access tokens** → New Token：
   - Organization 选 **All accessible organizations**（必须，否则发布会 401）
   - Scopes 选 **Custom defined** → 展开找到 **Marketplace** → 勾 **Manage**
3. 去 <https://marketplace.visualstudio.com/manage> 用同一账号创建 publisher，ID 必须和 `package.json` 里的 `publisher` 字段一致（当前是 `amiongogo`）。

然后：

```bash
npx @vscode/vsce login amiongogo    # 粘贴上面的 PAT，只需一次
npm run package
npx @vscode/vsce publish patch      # 自动升版本号 + 打包 + 上传
```

CI 里用 `VSCE_PAT` 环境变量代替 `login`。

### 3. Open VSX

Cursor、VSCodium、Gitpod 这些用的是 Open VSX 而不是微软的市场，要额外发一次：

```bash
npx ovsx create-namespace amiongogo -p <open-vsx-token>   # 只需一次
npx ovsx publish cc98-quiet-reader-0.1.1.vsix -p <open-vsx-token>
```

Token 在 <https://open-vsx.org/user-settings/tokens> 申请（用 GitHub 账号登录）。

### 发布前检查

- `package.json` 里的 `repository` / `bugs` / `homepage` 现在指向 `github.com/amiongogo/cc98-vscode`，仓库名不一样的话记得改。
- `npx @vscode/vsce ls` 可以在不打包的情况下预览进包的文件清单，确认 `src/`、`test/`、`node_modules/` 都被 `.vscodeignore` 挡住了。
- **关于扩展名字**：`displayName` 是中性的 `Markdown Notes Reader`（扩展列表里不显眼），但 `description` 如实写明了是 CC98 阅读器。别把 description 也改成误导性的——市场对「功能描述与实际不符」是有下架风险的，而真正影响低调程度的是编辑器里看到的东西（标签页文件名、侧边栏小节标题、文档内容），那些已经足够中性了。
- 如果只想自己用，其实不必上市场，第 1 条路完全够。

## 开发

```bash
npm run typecheck   # tsc --noEmit
npm test            # 渲染逻辑 + package.json 一致性
npm run watch       # esbuild watch
```

`npm test` 里有一组 manifest 检查：命令声明与实现是否对得上、菜单和快捷键有没有引用不存在的命令、视图有没有提供者、有没有命令被 `enablement: "false"` 禁用。最后一条是踩过的坑 —— 那个字段会连带禁掉 `TreeItem.command`，导致整个侧边栏点不动，而 tsc 完全看不见。想从命令面板隐藏命令，用 `menus.commandPalette` 的 `when: false`。

排查运行时问题：命令面板执行 **`CC98: 显示日志`**，输出面板里有每次请求的方法、路径、状态码和错误详情，以及激活时打印的扩展版本 —— 可以直接确认装上的是不是新版本。

用真实数据看渲染效果（只读，不点赞不回复）：

```bash
CC98_USER=... CC98_PASS=... npm run preview -- <topicId>
```

### 接口备忘

以下都是对着真实服务验证过的，和网页端 bundle 里的写法略有出入：

- 登录：`POST {openId}/connect/token`，password / refresh_token grant，`scope=cc98-api openid offline_access`
- 赞踩：`PUT /post/{postId}/like`，body `1`=赞 `2`=踩 **`3`=取消**；提交与当前相同的值会被 403 拒绝。读回来的 `likeState` 里 `0`=从未表态、`3`=表过又取消，两者都算中立
- 回复：`POST /topic/{topicId}/post`，body `{content, contentType, title:"", parentId?, isAnonymous, notifyAllReplier, clientType:1}`，`contentType` 0=UBB 1=Markdown；**响应体就是新楼层的 postId**
- 列表接口**不返回 `boardName`**（只有关注和收藏返回），版面名要靠 `/board/all` 自建 id→名字映射
- `tag1` / `tag2` 是数字 id 不是标签名
- `/topic/random-recommendation` 返回 `{topic, content}` 包一层，`/topic/random-recent` 是裸的 Topic
- 楼层 `floor` 从 **1** 开始，楼主看 `isLZ` 字段
- 版面的 `topicCount` 是主题数、`postCount` 是楼层数，翻页要用前者
- `/notification/reply` 和 `/at` 不带标题，作者和楼层在 `postBasicInfo` 里；`/notification/system` 的 `title` 只是分类名，正文在 `content`
- `/post/topic/user?topicid=` 会 404（真实签名还需要 `userId`）
- **所有分页接口的 `size` 上限都是 20**，超了返回 `400 invalid_from_or_size`；`from` 可以很大（深翻页正常）。`/topic/random-recent` 只认 `size`，多传一个 `from` 也会被拒
- **今日十大没有独立接口**，`/topic/hot-daily` 返回 400。它在首页数据 `/config/index` 的 `hotTopic` 字段里，固定 10 条，而且字段名和别处不同：作者是 `authorName` / `authorUserId`，时间是 `createTime`，没有 `lastPostTime`
- `/topic/random-recommendation` 的元素是 `{topic, content}`，`/topic/random-recent` 是裸 Topic —— 同一个「随机」家族两种形状
- 帖子正文里的图片是绝对地址（`https://file.cc98.org/v4-upload/...`），不存在懒加载占位，取一次就全有了

## 致谢

WPS 表格伪装的思路与部分交互设计来自 [NGA 优化摸鱼体验](https://greasyfork.org/zh-CN/scripts/393991-nga)。

## License

MIT
