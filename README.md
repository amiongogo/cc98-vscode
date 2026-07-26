# CC98 低调浏览

> 作者：季风

我把 CC98 做成了一个 VS Code 扩展：论坛内容会以只读 Markdown 文档的形式打开，列表像一份普通索引，帖子像一篇带注释的笔记。适合想在编辑器里安静地阅读、搜索和回复，又不想一直开着论坛网页的时候使用。

插件走 CC98 的开放 API，不是网页套壳，不需要模拟点击或加载完整论坛页面。它的灵感来自我写的油猴脚本 [CC98 摸鱼模式](https://greasyfork.org/zh-CN/scripts/585813)，但这里把内容完整放进 VS Code 的文档、链接和侧边栏工作流中。

## 能做什么

- 以 Markdown 文档浏览热门、新帖、版面、帖子、关注、精选和收藏。
- 直接输入帖子号、版面号或 CC98 链接跳转。
- 在文档中点击标题、版面、引用和翻页链接继续浏览，不显示显眼的站内 URL。
- 登录后查看提醒、收藏帖子、关注常用版面、点赞、点踩和回复。
- 提供独立回复框，支持引用楼层、匿名回复、通知回复者，以及 Markdown / UBB 两种正文格式。
- 默认不显示图片；需要时可以切换图片模式，并在 VS Code 的 Markdown 预览里查看。
- 支持 ZJU WebVPN，校验 ticket 与路由 Cookie，并在连接异常时给出可读日志。
- 不记录本地浏览历史。登录刷新令牌和 WebVPN 凭据只存放在 VS Code SecretStorage，不会写入 `settings.json`。

## 安装

### 从 VSIX 安装

下载发布页中的 `.vsix` 文件后，任选一种方式安装：

```bash
code --install-extension cc98-quiet-reader-<version>.vsix
```

或者在 VS Code 扩展视图按 <kbd>Ctrl+Shift+X</kbd>，点击右上角 `...`，选择“从 VSIX 安装”。Cursor、VSCodium 和 Windsurf 同样支持安装 VSIX，只需将 `code` 换成对应 CLI。

安装完成后重载 VS Code 窗口一次。

### 从源码运行

```bash
git clone https://github.com/amiongogo/cc98-vscode.git
cd cc98-vscode
npm install
```

用 VS Code 打开目录，按 <kbd>F5</kbd> 启动“扩展开发宿主”。开发时可另开终端运行 `npm run watch`；修改后在开发宿主中重载窗口即可。

## 第一次使用

1. 打开命令面板：<kbd>Ctrl+Shift+P</kbd>。
2. 输入并执行 `CC98: 打开热门`，可以先匿名浏览热门、版面和帖子；登录后还可打开新帖。
3. 需要关注、收藏、提醒、回复或点赞时，执行 `CC98: 登录`，输入 CC98 用户名和密码。
4. 常用入口也可以从资源管理器底部的“文档目录”打开。回复、提醒和收藏会显示在同一处。

密码只用于向 CC98 登录中心换取令牌；扩展只保存刷新令牌。执行 `CC98: 退出登录` 可清除本地登录态。

## 浏览帖子

帖子和列表会在编辑器中以 `cc98:` 开头的只读 Markdown 文档打开。帖子标题、版面名、翻页、引用中的“查看原帖”都是可点击链接：按住 <kbd>Ctrl</kbd> 点击即可跳转，macOS 上使用 <kbd>Cmd</kbd>。

`CC98: 跳转到帖子或版面` 支持以下输入：

```text
6583516
b459
https://www.cc98.org/topic/6583516/1
```

侧边栏“文档目录”可查看版面并管理已关注的版面；登录后还能使用“提醒”和“收藏”。`CC98: 关闭全部` 会关闭全部 CC98 文档并收起相关视图。

### 快捷键

插件只保留以下三个全局快捷键，其余操作请使用 CodeLens、侧边栏或命令面板。

| 快捷键 | 功能 |
| --- | --- |
| <kbd>Alt+Shift+T</kbd> | 打开今日热门 |
| <kbd>Alt+Shift+N</kbd> | 打开新帖 |
| <kbd>Alt+Shift+H</kbd> | 关闭全部 CC98 文档 |

## 回复、收藏与提醒

登录后，打开任意帖子，侧边栏中的“批注”会成为该帖的回复框。可以直接输入内容，也可以通过楼层上方的“引用”操作插入引用；在回复框中按 <kbd>Ctrl+Enter</kbd> 提交。

回复默认使用 Markdown，可在设置中改成 UBB。匿名回复和“通知所有回复过的人”也可在回复框中选择，或通过配置设置默认值。

文档的 CodeLens 操作可以点赞、点踩、引用或收藏。若希望界面更低调，可将 `cc98.postActions` 设为 `hover`，仅在悬停时显示操作；设为 `none` 则从文档中隐藏这些入口，仍可从命令面板执行。

## 图片与预览

默认关闭图片显示，正文中的图片只显示为 `[图片]`，文档更像普通笔记。执行 `CC98: 切换图片显示` 可开启。

VS Code 的源码编辑器不会直接渲染 Markdown 图片。开启图片后，再执行 `CC98: 在侧边打开预览` 查看图片。图片地址会跟随 WebVPN 设置自动改写。

## ZJU WebVPN

在校外使用时，先在设置中开启 `cc98.webvpn.enabled`，然后执行 `CC98: 设置 webvpn 凭据`。命令会依次显示两个密码输入框，分别填写浏览器中 `webvpn.zju.edu.cn` 的 Cookie 值：

```text
wengine_vpn_ticketwebvpn_zju_edu_cn
route
```

这两个字段缺一不可：ticket 负责认证，`route` 将请求固定到保存该会话的网关节点。只填 ticket 会导致请求时好时坏。可以在浏览器开发者工具的“应用/Application”或“存储/Storage”面板中找到 `webvpn.zju.edu.cn` 的 Cookie；输入框只需要各自的值，粘贴 `名称=值` 也可以。

启用后，API、登录中心、站点跳转和图片都会自动经由 WebVPN 访问，无需手动计算或填写加密后的地址。网关更新 ticket 或 route 时，扩展会在本次运行中接收更新。

如果无法访问，依次执行：

1. `CC98: 设置 webvpn 凭据`，确认两个 Cookie 都来自当前已登录的 WebVPN 会话。
2. `CC98: 连接自检`，检查版面、十大、热榜和个人信息。
3. `CC98: 显示日志`，查看请求状态和具体错误。

WebVPN Cookie 是敏感凭据。不要把它们粘贴到 issue、聊天记录或截图中。

## 常用命令

| 命令 | 用途 |
| --- | --- |
| `CC98: 登录` / `CC98: 退出登录` | 管理 CC98 登录状态 |
| `CC98: 打开热门` | 打开今日热门和本周热门入口 |
| `CC98: 打开新帖` | 打开按发布时间排序的新帖列表，需要登录 |
| `CC98: 打开版面列表` | 浏览全部版面 |
| `CC98: 打开关注` / `打开精选` / `打开收藏` | 打开个人化列表 |
| `CC98: 跳转到帖子或版面` | 按编号或链接打开内容 |
| `CC98: 在浏览器中打开` | 用系统浏览器打开当前论坛页面 |
| `CC98: 收藏 / 取消收藏` | 收藏当前帖子 |
| `CC98: 切换图片显示` / `在侧边打开预览` | 控制图片与预览 |
| `CC98: 设置 webvpn 凭据` | 设置 WebVPN ticket 和 route |
| `CC98: 切换 webvpn` | 开启或关闭 WebVPN，并刷新当前 CC98 文档 |
| `CC98: 连接自检` / `显示日志` | 诊断网络、认证与 WebVPN 问题 |
| `CC98: 关闭全部` | 关闭所有 CC98 文档 |

## 配置

在 VS Code 设置中搜索 `cc98`。常用配置如下：

| 配置项 | 默认值 | 说明 |
| --- | --- | --- |
| `cc98.webvpn.enabled` | `false` | 通过 ZJU WebVPN 访问 |
| `cc98.webvpn.baseUrl` | `https://webvpn.zju.edu.cn` | WebVPN 服务地址 |
| `cc98.apiBaseUrl` | `https://api.cc98.org` | CC98 API 地址 |
| `cc98.openIdBaseUrl` | `https://openid.cc98.org` | CC98 登录中心地址 |
| `cc98.webBaseUrl` | `https://www.cc98.org` | 网页地址，用于浏览器跳转与端点探测 |
| `cc98.autoDetectEndpoints` | `true` | 启动时自动读取网页配置校正接口地址 |
| `cc98.requestTimeout` | `15000` | 单次请求超时，单位毫秒 |
| `cc98.listPageSize` / `cc98.postPageSize` | `20` / `10` | 每页主题数 / 楼层数，最大均为 20 |
| `cc98.postActions` | `codelens` | `codelens`、`hover` 或 `none` |
| `cc98.showImages` / `cc98.showSignature` | `false` / `false` | 是否显示图片和签名档 |
| `cc98.replyContentType` | `markdown` | 回复格式：`markdown` 或 `ubb` |
| `cc98.notifyAllReplier` | `false` | 回复时默认通知所有回复过的人 |
| `cc98.restoreTabsOnStartup` | `false` | 是否在下次启动时恢复 CC98 文档标签 |
| `cc98.fileNameTemplate.topic` / `cc98.fileNameTemplate.list` | 内置模板 | 自定义帖子和列表的标签页文件名 |

## 排错

大部分问题可以从 `CC98: 显示日志` 开始。输出面板会记录扩展版本、请求方法、路径、状态码和错误原因。

| 现象 | 处理方式 |
| --- | --- |
| 命令无法执行或刚安装后行为仍是旧版 | 重载 VS Code 窗口，确认已安装最新 VSIX |
| 关注、收藏、提醒或回复提示未登录 | 执行 `CC98: 登录`；若仍失败，退出后重新登录 |
| 请求超时 | 检查网络、代理设置和 `cc98.requestTimeout` |
| WebVPN 返回登录页 | 重新设置 ticket 和 `route`，两项都从当前浏览器会话获取 |
| 某些内容打开失败 | 执行“连接自检”并查看日志中的状态码；内容也可能已删除或无权限访问 |
| 图片没有显示 | 开启图片显示后，在侧边 Markdown 预览中查看 |

## 开发与发布

```bash
npm run typecheck  # TypeScript 类型检查
npm test           # 单元测试与扩展清单一致性检查
npm run watch      # 开发时持续构建
npm run package    # 生产构建
npm run vsix       # 构建并生成 VSIX
```

生成的文件名为 `cc98-quiet-reader-<version>.vsix`。发布前请先更新 `package.json` 中的版本号，并确认仓库、问题反馈地址与 publisher 配置正确。

## 致谢

WPS 表格伪装的思路和部分交互设计参考了 [NGA 优化摸鱼体验](https://greasyfork.org/zh-CN/scripts/393991-nga)。

## License

[MIT](LICENSE)
