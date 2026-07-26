# 更新日志

## 0.1.0 — 2026-07-26

首个版本，把油猴脚本 [CC98 摸鱼模式](https://greasyfork.org/zh-CN/scripts/585813) 的低调浏览搬到 VSCode。

- 以 `cc98:` 虚拟只读 Markdown 文档呈现：帖子正文用「注释元信息风」，列表用「层级列表」，标签页显示中性文件名。
- 站内跳转靠 `DocumentLinkProvider`：标题、版面名、翻页、引用块里的「查看原帖」都是可 Ctrl+点击的范围，正文里不留任何 URL。
- 侧边栏挂在资源管理器下：文档目录（版面树）、批注（回复框，支持匿名与通知回复者）、提醒（回复我的 / @ 我的 / 系统通知）、最近与收藏。
- 赞 / 踩 / 引用通过 CodeLens（可切 hover 或关闭）与 Alt+Shift 快捷键。
- 覆盖版面列表、版面帖子列表、四个热榜、关注、精选、收藏、通知与帖子正文页。
- 登录走 OAuth2 password grant，密码不落盘，只在 SecretStorage 里存 refresh token。
