import assert from 'node:assert/strict';
import test from 'node:test';

await import('./build.mjs');
const {
  DocBuilder,
  MAX_PAGE_SIZE,
  clampPageSize,
  createWebvpnCookie,
  decodeRoute,
  encodeHost,
  encodeRoute,
  hasWebvpnRoute,
  normalizeWebvpnCookie,
  setWebvpnCookie,
  toWebvpnOrigin,
  toWebvpnUrl,
  updateWebvpnCookies,
  webvpnCookie,
  parseCc98Link,
  parseWebPath,
  renderTopic,
  toPost,
  ubbToMarkdown,
  withPage
} = await import('./.build/render.mjs');

const ubb = (input, showImages = false) => ubbToMarkdown(input, { showImages });

test('UBB：嵌套引用不会漏出闭合标签', () => {
  const input = '[quote][b]外层[/b]\n[quote][b]内层[/b]\n甲[/quote]乙[/quote]丙';
  const output = ubb(input);
  assert.ok(!output.includes('[/quote]'), `漏出了闭合标签:\n${output}`);
  assert.ok(output.includes('> > **内层**'), `内层引用没有加深:\n${output}`);
  assert.ok(output.trimEnd().endsWith('丙'));
});

test('UBB：未闭合的标签不会吞掉后面的正文', () => {
  const output = ubb('前面[b]加粗没关\n后面还有字');
  assert.ok(output.includes('后面还有字'), output);
});

test('UBB：基础行内标签', () => {
  assert.equal(ubb('[b]粗[/b]'), '**粗**');
  assert.equal(ubb('[i]斜[/i]'), '*斜*');
  assert.equal(ubb('[del]删[/del]'), '~~删~~');
  assert.equal(ubb('[u]下划线[/u]'), '下划线');
});

test('UBB：装饰性标签只脱壳', () => {
  assert.equal(ubb('[color=green][size=4]文字[/size][/color]'), '文字');
  assert.equal(ubb('[未知标签]文字[/未知标签]'), '[未知标签]文字[/未知标签]', '非 ASCII 标签名不参与解析');
  assert.equal(ubb('[whatever]文字[/whatever]'), '文字');
});

test('UBB：链接与图片', () => {
  assert.equal(ubb('[url=/topic/123]看这里[/url]'), '[看这里](/topic/123)');
  assert.equal(ubb('[url]https://a.b/c[/url]'), '<https://a.b/c>');
  assert.equal(ubb('[img]https://a.b/x.png[/img]'), '[图片]');
  assert.equal(ubb('[img]https://a.b/x.png[/img]', true), '![](https://a.b/x.png)');
});

test('UBB：代码块内部不再解析', () => {
  const output = ubb('[code]if (a[b] > 0) { [b]x[/b]; }[/code]');
  assert.ok(output.includes('```'), output);
  assert.ok(output.includes('[b]x[/b]'), `代码块里的标签被解析了:\n${output}`);
});

test('UBB：表情标签直接丢弃', () => {
  assert.equal(ubb('哈哈[cc9801]'), '哈哈');
  assert.equal(ubb('哈哈[em_12]'), '哈哈');
});

test('UBB：正文里的 markdown 记号原样保留（源码视图优先）', () => {
  assert.equal(ubb('a*b*c'), 'a*b*c');
  assert.equal(ubb('# 不是标题'), '# 不是标题');
  assert.ok(ubb('看 <div> 标签').includes('\\<div>'), '像 HTML 的片段要中和掉');
});

test('分页：size 必须夹在 CC98 的 20 以内', () => {
  // 超过 20 服务端直接 400 invalid_from_or_size，所以宁可少取也不能越界。
  assert.equal(MAX_PAGE_SIZE, 20);
  assert.equal(clampPageSize(30, 10), 20);
  assert.equal(clampPageSize(20, 10), 20);
  assert.equal(clampPageSize(10, 20), 10);
  assert.equal(clampPageSize(0, 10), 10, '非法值回退到默认');
  assert.equal(clampPageSize(-5, 10), 10);
  assert.equal(clampPageSize(Number.NaN, 10), 10);
  assert.equal(clampPageSize('15', 10), 15, '设置里存成字符串也要能用');
});

test('webvpn：主机名加密和真实 URL 对得上', () => {
  // 基准取自实际可用的 webvpn 地址：
  // https://webvpn.zju.edu.cn/https/77726476706e69737468656265737421e7e056d22433310830079bab/topic/6583815/2
  const known = '77726476706e69737468656265737421e7e056d22433310830079bab';
  assert.equal(encodeHost('www.cc98.org'), known);
  assert.equal(known.slice(0, 32), Buffer.from('wrdvpnisthebest!').toString('hex'), '前 32 位就是 iv 本身');

  const base = 'https://webvpn.zju.edu.cn';
  assert.equal(toWebvpnOrigin('https://www.cc98.org', base), `${base}/https/${known}`);
  assert.equal(
    toWebvpnUrl('https://www.cc98.org/topic/6583815/2#1', base),
    `${base}/https/${known}/topic/6583815/2#1`
  );

  // 各子域前缀必须不同，否则说明加密没起作用。
  const hosts = ['www.cc98.org', 'api.cc98.org', 'openid.cc98.org', 'file.cc98.org'];
  const encoded = hosts.map(encodeHost);
  assert.equal(new Set(encoded).size, hosts.length, '不同主机名不能算出同一个前缀');
  for (const value of encoded) {
    assert.match(value, /^[0-9a-f]+$/);
  }
});

test('webvpn：已经是 webvpn 的地址不再二次包装，非 http 协议原样返回', () => {
  const base = 'https://webvpn.zju.edu.cn';
  const wrapped = toWebvpnUrl('https://file.cc98.org/a.webp', base);
  assert.equal(toWebvpnUrl(wrapped, base), wrapped);
  assert.equal(toWebvpnUrl('data:image/png;base64,AAA', base), 'data:image/png;base64,AAA');
  assert.equal(toWebvpnUrl('不是网址', base), '不是网址');
});

test('webvpn：凭据必须同时包含 ticket 和粘滞路由 Cookie', () => {
  const name = 'wengine_vpn_ticketwebvpn_zju_edu_cn';
  assert.equal(normalizeWebvpnCookie('ticket-value'), `${name}=ticket-value`);
  assert.equal(hasWebvpnRoute(normalizeWebvpnCookie('ticket-value')), false);
  const complete = `${name}=ticket-value; route=sticky-node`;
  assert.equal(normalizeWebvpnCookie(`Cookie: ${complete}`), complete);
  assert.equal(hasWebvpnRoute(complete), true);
  assert.equal(createWebvpnCookie(`${name}=ticket-value`, 'route=sticky-node'), complete);
});

test('webvpn：响应下发的 ticket 和 route 会更新内存 Cookie jar', () => {
  setWebvpnCookie('wengine_vpn_ticketwebvpn_zju_edu_cn=old; route=old-node; unrelated=value');
  const headers = new Headers();
  headers.append('Set-Cookie', 'wengine_vpn_ticketwebvpn_zju_edu_cn=new; Path=/; HttpOnly');
  headers.append('Set-Cookie', 'route=new-node; Path=/');
  assert.equal(updateWebvpnCookies(headers), true);
  assert.equal(webvpnCookie(), 'wengine_vpn_ticketwebvpn_zju_edu_cn=new; route=new-node; unrelated=value');
});

test('图片：开图模式下地址会经过改写钩子', () => {
  const input = '[img]https://file.cc98.org/v4-upload/d/2026/0727/zgkjgdat.webp[/img]';
  assert.equal(ubb(input), '[图片]');
  assert.equal(ubb(input, true), '![](https://file.cc98.org/v4-upload/d/2026/0727/zgkjgdat.webp)');
  const viaWebvpn = ubbToMarkdown(input, {
    showImages: true,
    rewriteUrl: url => toWebvpnUrl(url, 'https://webvpn.zju.edu.cn')
  });
  assert.match(viaWebvpn, /^!\[\]\(https:\/\/webvpn\.zju\.edu\.cn\/https\/[0-9a-f]+\/v4-upload\/d\/2026\/0727\/zgkjgdat\.webp\)$/);
});

test('路由：编解码往返', () => {
  const routes = [
    { kind: 'boards' },
    { kind: 'board', boardId: 459, page: 3 },
    { kind: 'topic', topicId: 6582226, page: 2 },
    { kind: 'hot', span: 'weekly' },
    { kind: 'newTopics', page: 3 },
    { kind: 'followed', page: 1 },
    { kind: 'recommended' },
    { kind: 'favorites', page: 4 },
    { kind: 'notifications', type: 'at', page: 2 }
  ];
  for (const route of routes) {
    assert.deepEqual(decodeRoute(encodeRoute(route)), route);
  }
});

test('路由：解析 CC98 网页地址', () => {
  assert.deepEqual(parseWebPath('/topic/6582226/2'), { kind: 'topic', topicId: 6582226, page: 2 });
  assert.deepEqual(parseWebPath('https://www.cc98.org/board/459'), { kind: 'board', boardId: 459, page: 1 });
  assert.deepEqual(parseWebPath('/boardList'), { kind: 'boards' });
  assert.deepEqual(parseWebPath('/newTopics'), { kind: 'newTopics', page: 1 });
  assert.deepEqual(
    parseWebPath('/https/77726476706e69737468656265737421e7e056d22433310830079bab/topic/1/2'),
    { kind: 'topic', topicId: 1, page: 2 },
    'webvpn 前缀要被剥掉'
  );
  assert.equal(parseWebPath('/usercenter'), undefined);
});

test('路由：只接管 CC98 自家的链接', () => {
  assert.deepEqual(parseCc98Link('/topic/1'), { kind: 'topic', topicId: 1, page: 1 });
  assert.deepEqual(parseCc98Link('https://www.cc98.org/topic/1'), { kind: 'topic', topicId: 1, page: 1 });
  assert.equal(parseCc98Link('https://example.com/topic/1'), undefined, '外站的同名路径不能被当成帖子');
  assert.equal(parseCc98Link('mailto:a@b.c'), undefined);
});

test('路由：翻页对不支持翻页的页面无副作用', () => {
  assert.deepEqual(withPage({ kind: 'board', boardId: 1, page: 1 }, 5), { kind: 'board', boardId: 1, page: 5 });
  assert.deepEqual(withPage({ kind: 'newTopics', page: 1 }, 5), { kind: 'newTopics', page: 5 });
  assert.deepEqual(withPage({ kind: 'recommended' }, 5), { kind: 'recommended' });
  assert.deepEqual(withPage({ kind: 'topic', topicId: 1, page: 3 }, 0), { kind: 'topic', topicId: 1, page: 1 });
});

test('DocBuilder：正文里的站内链接被吸收成可点击范围', () => {
  const builder = new DocBuilder();
  builder.push('# 标题');
  builder.pushBlock('看 [原帖](/topic/6582226/1#3) 和 [外站](https://example.com/x)');
  const text = builder.build();
  assert.ok(!text.includes('](/topic/'), `站内链接的 URL 应该被摘掉:\n${text}`);
  assert.ok(text.includes('](https://example.com/x)'), '外站链接应保留 markdown 语法');
  assert.equal(builder.links.length, 1);
  const [link] = builder.links;
  assert.equal(link.line, 1);
  assert.deepEqual(link.route, { kind: 'topic', topicId: 6582226, page: 1 });
  assert.equal(text.split('\n')[link.line].slice(link.start, link.end), '原帖');
});

test('帖子渲染：楼层锚点、楼主标记与元信息注释', () => {
  const topic = {
    id: 1,
    title: '标题',
    boardId: 68,
    boardName: '学习天地',
    userId: 1,
    userName: '甲',
    replyCount: 1,
    hitCount: 10,
    time: '2026-07-24T11:31:00',
    lastPostTime: '2026-07-24T11:36:00',
    lastPostUser: '乙',
    tags: [],
    isAnonymous: false
  };
  const posts = [
    toPost({ id: 11, floor: 1, userName: '甲', time: '2026-07-24T11:31:00', content: '正文一', contentType: 0, isLZ: true, likeCount: 2, dislikeCount: 0, likeState: 1 }),
    toPost({ id: 12, floor: 2, userName: '乙', time: '2026-07-24T11:36:00', content: '[quote]正文一[/quote]回应', contentType: 0, isLZ: false })
  ];
  const rendered = renderTopic({
    route: { kind: 'topic', topicId: 1, page: 1 },
    topic,
    posts,
    page: 1,
    totalPages: 2
  });
  const lines = rendered.text.split('\n');
  assert.equal(lines[0], '# 标题');
  assert.ok(lines[1].startsWith('<!-- board=学习天地'), lines[1]);
  assert.equal(rendered.posts.length, 2);
  assert.ok(lines[rendered.posts[0].line].includes(' op '), '楼主要标出来');
  assert.ok(!lines[rendered.posts[1].line].includes(' op '), '非楼主不该有标记');
  assert.equal(rendered.posts[0].likeState, 1);
  // 版面名 + 下一页
  assert.ok(rendered.links.some(link => link.route.kind === 'board'));
  assert.ok(rendered.links.some(link => link.route.kind === 'topic' && link.route.page === 2));
  assert.ok(rendered.text.trimEnd().endsWith('-->'), '结尾是翻页注释');
});
