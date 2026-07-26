// 测试入口：把纯渲染 / 解析逻辑打成一个可在 Node 里直接跑的包。
// 这些模块只通过 config.ts 间接碰到 vscode，构建时会用 test/vscode-stub.mjs 顶掉。
export { ubbToMarkdown, markdownContent } from '../src/render/ubb';
export { renderTopic, totalTopicPages } from '../src/render/topic';
export { renderTopicList, renderBoardList, renderNotificationList } from '../src/render/list';
export { toBoard, toBoardCategory, toNotification, toPost, toTopic } from '../src/api/types';
export { decodeRoute, encodeRoute, parseCc98Link, parseWebPath, routeKey, routeToWebPath, withPage } from '../src/model/route';
export { DocBuilder } from '../src/render/document';
export { MAX_PAGE_SIZE, clampPageSize } from '../src/config';
export { createWebvpnCookie, encodeHost, hasWebvpnRoute, isWebvpnUrl, normalizeWebvpnCookie, setWebvpnCookie, toWebvpnOrigin, toWebvpnUrl, updateWebvpnCookies, webvpnCookie } from '../src/webvpn';
