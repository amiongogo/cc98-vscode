# 更新日志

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
