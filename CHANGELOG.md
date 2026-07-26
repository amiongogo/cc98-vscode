# 更新日志

## 未发布

- **修复：webvpn 请求时好时坏。** 除 `wengine_vpn_ticketwebvpn_zju_edu_cn` 外，WebVPN 还要求粘滞会话 Cookie `route`；以前只提示复制 ticket 字段，导致请求随机落到未登录节点。现在设置凭据时会分两步收集 ticket 和 route，启动和自检会检测遗漏；并会接收网关后续下发的 ticket / route 更新。

## 0.1.4 — 2026-07-27

- **修复：打进 vsix 的一直是几个版本之前的代码。** `vsce package` 自己不做构建，而 `package.json` 里没有 `vscode:prepublish` 钩子，于是它把磁盘上现存的 `dist/extension.js` 原样打包。0.1.1 到 0.1.3 的三轮验证都是 `tsc --noEmit`（只查类型不产出）加单元测试（跑的是另一份 bundle），三道检查全绿，装进 VSCode 的却是旧产物 —— 0.1.1 之后的所有改动都没真正生效。
  - 加上 `vscode:prepublish`，`vsix` 脚本也显式先构建。
  - `npm test` 现在会构建真正的扩展产物，并校验每个声明的命令都在里面、已删除的命令不在里面。这条检查能直接抓到产物过期。

## 0.1.3 — 2026-07-27

- **修复：新命令报 `command not found`。** 0.1.2 在 `activate()` 最开头加了一句没加保护的 `await context.secrets.get(...)` 读 webvpn 凭据。这个 await 一旦 reject（比如系统钥匙串不可用），`activate` 直接抛出、**所有命令都不会注册**，而命令面板照样从 manifest 里读到条目 —— 于是每个命令都是「存在但找不到」。现在 `activate` 改成同步函数，命令注册全部前置，异步初始化挪进 `bootstrap()` 且逐步吞异常；`Auth` 里读 SecretStorage 的地方也都加了护栏。
- **修复：命令面板显示成「CC98: CC98: 登录」。** 命令同时设了 `category` 和带前缀的 `title`，VSCode 会拼成 `category: title`。27 个命令的标题统一去掉了重复前缀。
- 新增两条回归测试：命令标题不得重复 `category` 前缀；`activate` 必须是同步函数（非 async 就无法在顶层 await，其余交给 tsc 强制）。

## 0.1.2 — 2026-07-27

- **修复：今日热门抓错了帖子。** 之前用的是 `/topic/random-recent`（随机最近），和网页上的「今日十大」不是一回事。十大没有独立接口（`/topic/hot-daily` 返回 400），它在首页数据 `/config/index` 的 `hotTopic` 里，固定 10 条；字段名也不同，作者是 `authorName` 而非 `userName`。顺带修掉十大没有最后回复信息却仍标着「最后」的问题。
- **新增有图模式。** `Alt+Shift+I` 切换，`Alt+Shift+V` 在侧边开预览——源码视图不渲染图片，看图要靠预览。走 API 拿到的是现成的绝对地址，不受网页端懒加载影响。
- **新增 webvpn 模式。** 打开 `cc98.webvpn.enabled` 后，API、登录中心、站点地址和帖子里的图片地址全部自动改写。前缀是按 webvpn 的加密规则（AES-128-CFB，key/iv 均为 `wrdvpnisthebest!`）算出来的，各子域各不相同，不需要手填。还需执行 `CC98: 设置 webvpn 凭据` 粘贴浏览器 Cookie（存 SecretStorage）。
- 新增 `CC98: 连接自检`：依次打通登录中心、版面、十大、热榜，逐项结果写进日志，方便定位 webvpn 或网络问题。

## 0.1.1 — 2026-07-27

- **修复：侧边栏所有条目点击无反应。** `cc98.open` 被标了 `enablement: "false"`（本意只是想让它从命令面板消失），而这个字段会连带禁掉 `TreeItem.command` —— 版面、通知、收藏用的都是这一个命令，于是全部失效。隐藏命令面板条目改用 `menus.commandPalette` 的 `when: false`。
- **修复：今日热门加载失败。** CC98 所有分页接口的 `size` 上限是 20，超过返回 `400 invalid_from_or_size`；今日热门写死了 `size=30`。现在统一在配置层夹到 20，`listPageSize` / `postPageSize` 的上限也从 50 / 30 改成 20，这个 error code 还会被翻译成人话。
- **移除本地浏览历史。** 「最近与收藏」拆成只剩「收藏」，数据全部来自 CC98 自己的收藏夹，本地不再留任何浏览痕迹；`cc98.historyLimit` 配置项一并删除。
- 新增 `CC98: 显示日志`：输出面板记录每次请求的方法、路径、状态码，激活时打印扩展版本，方便确认装的是哪个版本。
- 新增 manifest 一致性测试：命令声明与实现是否对得上、菜单与快捷键有无悬空引用、视图有无提供者、有无命令被 `enablement` 禁用。

## 0.1.0 — 2026-07-26

首个版本，把油猴脚本 [CC98 摸鱼模式](https://greasyfork.org/zh-CN/scripts/585813) 的低调浏览搬到 VSCode。

- 以 `cc98:` 虚拟只读 Markdown 文档呈现：帖子正文用「注释元信息风」，列表用「层级列表」，标签页显示中性文件名。
- 站内跳转靠 `DocumentLinkProvider`：标题、版面名、翻页、引用块里的「查看原帖」都是可 Ctrl+点击的范围，正文里不留任何 URL。
- 侧边栏挂在资源管理器下：文档目录（版面树）、批注（回复框，支持匿名与通知回复者）、提醒（回复我的 / @ 我的 / 系统通知）、收藏。
- 赞 / 踩 / 引用通过 CodeLens（可切 hover 或关闭）与 Alt+Shift 快捷键。
- 覆盖版面列表、版面帖子列表、四个热榜、关注、精选、收藏、通知与帖子正文页。
- 登录走 OAuth2 password grant，密码不落盘，只在 SecretStorage 里存 refresh token。
