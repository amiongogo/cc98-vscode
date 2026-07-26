// 用真实 CC98 数据跑一遍渲染层，把成品 Markdown 打出来。
// 只读：不点赞、不回复。
//   $env:CC98_USER='...'; $env:CC98_PASS='...'; node test/preview.mjs [topicId]
// 先构建再动态导入：静态 import 会在构建产物存在之前就解析。
await import('./build.mjs');
const {
  renderBoardList,
  renderNotificationList,
  renderTopic,
  renderTopicList,
  toBoardCategory,
  toNotification,
  toPost,
  toTopic,
  totalTopicPages
} = await import('./.build/render.mjs');

const USER = process.env.CC98_USER;
const PASS = process.env.CC98_PASS;
const API = 'https://api.cc98.org';
const OPENID = 'https://openid.cc98.org';
const POST_PAGE_SIZE = 10;
const LIST_PAGE_SIZE = 20;

const tokenResponse = await fetch(`${OPENID}/connect/token`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({
    client_id: '9a1fd200-8687-44b1-4c20-08d50a96e5cd',
    client_secret: '8b53f727-08e2-4509-8857-e34bf92b27f2',
    grant_type: 'password',
    username: USER,
    password: PASS,
    scope: 'cc98-api openid offline_access'
  }).toString()
});
if (!tokenResponse.ok) {
  throw new Error(`登录失败 HTTP ${tokenResponse.status}`);
}
const token = await tokenResponse.json();
const auth = `${token.token_type} ${token.access_token}`;

async function get(path) {
  const res = await fetch(`${API}${path}`, { headers: { Authorization: auth, Accept: 'application/json' } });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ${path}`);
  }
  return res.json();
}

function unwrap(list) {
  return list.map(item => toTopic(item && typeof item.topic === 'object' && item.topic ? item.topic : item));
}

const boardNames = new Map();
const categories = (await get('/board/all')).map(toBoardCategory);
for (const category of categories) {
  for (const board of category.boards) {
    boardNames.set(board.id, board.name);
  }
}
function fillBoards(topics) {
  for (const topic of topics) {
    if (!topic.boardName && topic.boardId) {
      topic.boardName = boardNames.get(topic.boardId) ?? '';
    }
  }
  return topics;
}

function section(title, text) {
  console.log(`\n${'='.repeat(72)}\n== ${title}\n${'='.repeat(72)}`);
  console.log(text);
}

// ---- 版面列表 ----
section('版面列表', renderBoardList({ kind: 'boards' }, categories).text);

// ---- 版面内帖子列表 ----
const boardId = Number(process.env.CC98_BOARD || categories.find(c => c.boards.length > 3)?.boards[0].id || 758);
const boardRaw = await get(`/board/${boardId}`);
const boardTopics = fillBoards(unwrap(await get(`/board/${boardId}/topic?from=0&size=${LIST_PAGE_SIZE}`)));
section(`版面 ${boardId}`, renderTopicList({
  route: { kind: 'board', boardId, page: 1 },
  title: boardRaw.name,
  subtitle: `今日 ${boardRaw.todayCount} · 主题 ${boardRaw.topicCount}`,
  topics: boardTopics,
  page: 1,
  totalPages: Math.max(1, Math.ceil(boardRaw.topicCount / LIST_PAGE_SIZE)),
  hasNext: boardTopics.length >= LIST_PAGE_SIZE,
  showBoard: false
}).text);

// ---- 今日十大（首页数据，不是独立接口）----
const indexData = await get('/config/index');
const daily = fillBoards((indexData.hotTopic || []).map(item => toTopic(item)));
section(`今日热门话题（${daily.length} 条）`, renderTopicList({
  route: { kind: 'hot', span: 'daily' },
  title: '今日热门话题',
  topics: daily,
  page: 1,
  hasNext: false,
  showBoard: true
}).text);

// ---- 热榜 ----
const hot = fillBoards(unwrap(await get('/topic/hot-weekly'))).slice(0, 8);
section('本周热门话题（截断到 8 条）', renderTopicList({
  route: { kind: 'hot', span: 'weekly' },
  title: '本周热门话题',
  topics: hot,
  page: 1,
  hasNext: false,
  showBoard: true
}).text);

// ---- 精选（验证 {topic, content} 包一层的解包）----
const picked = fillBoards(unwrap(await get('/topic/random-recommendation?size=5')));
section('精选', renderTopicList({
  route: { kind: 'recommended' },
  title: '精选',
  subtitle: '每次刷新都会换一批',
  topics: picked,
  page: 1,
  hasNext: false,
  showBoard: true
}).text);

// ---- 帖子正文 ----
const topicId = Number(process.argv[2] || boardTopics[0].id);
const topic = toTopic(await get(`/topic/${topicId}`));
if (!topic.boardName) {
  topic.boardName = boardNames.get(topic.boardId) ?? '';
}
const posts = (await get(`/topic/${topicId}/post?from=0&size=${POST_PAGE_SIZE}`)).map(toPost);
const rendered = renderTopic({
  route: { kind: 'topic', topicId, page: 1 },
  topic,
  posts,
  page: 1,
  totalPages: totalTopicPages(topic, POST_PAGE_SIZE)
});
section(`帖子 ${topicId}`, rendered.text);
console.log(`-- 锚点 ${rendered.posts.length} 个，链接 ${rendered.links.length} 个`);
console.log(`-- 楼层: ${rendered.posts.map(p => `#${p.floor}@L${p.line}(${p.likeCount}/${p.dislikeCount})`).join(' ')}`);
console.log(`-- 链接: ${rendered.links.map(l => `L${l.line}[${l.start},${l.end})->${l.route.kind}`).join(' ')}`);

// ---- 通知 ----
for (const kind of ['reply', 'at', 'system']) {
  const raw = await get(`/notification/${kind}?from=0&size=5`);
  const items = raw.map(toNotification);
  const missing = [...new Set(items.filter(i => !i.title && i.topicId).map(i => i.topicId))];
  const titles = await Promise.all(missing.map(id => get(`/topic/${id}`).then(t => t.title).catch(() => '')));
  const lookup = new Map(missing.map((id, index) => [id, titles[index]]));
  for (const item of items) {
    if (!item.title) {
      item.title = lookup.get(item.topicId) ?? '';
    }
  }
  section(`通知 / ${kind}`, renderNotificationList({
    route: { kind: 'notifications', type: kind, page: 1 },
    title: kind,
    items,
    page: 1,
    hasNext: false,
    pageSize: POST_PAGE_SIZE
  }).text);
}
