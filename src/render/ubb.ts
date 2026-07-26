/**
 * UBB -> Markdown。
 *
 * CC98 的 UBB 方言没有正式文档，而且历史帖里什么写法都有，所以这里的原则是
 * 「认识的标签好好翻译，不认识的标签直接脱掉只留内容」——绝不因为一个怪标签
 * 把整段正文吞掉。
 */

export interface UbbOptions {
  /** false 时图片渲染成 `[图片]` 占位，源码视图更干净。 */
  showImages: boolean;
  /**
   * 改写站内资源地址。webvpn 模式下图片也得走代理，否则预览里全是裂图。
   * 不传就原样输出。
   */
  rewriteUrl?: (url: string) => string;
}

interface TextNode {
  type: 'text';
  value: string;
}

interface RawNode {
  type: 'raw';
  tag: string;
  value: string;
}

interface TagNode {
  type: 'tag';
  name: string;
  arg: string;
  children: Node[];
}

type Node = TextNode | RawNode | TagNode;

const TAG_RE = /\[(\/?)([a-zA-Z][a-zA-Z0-9_]*)(?:=([^\]]*))?\]/g;

/** 这些标签的内容不做二次解析。 */
const RAW_TAGS = new Set(['code', 'pre']);

/** 纯装饰，脱掉标签保留内容。 */
const TRANSPARENT_TAGS = new Set([
  'color', 'size', 'font', 'align', 'bg', 'backcolor', 'float', 'p', 'span', 'div', 'hide', 'sup', 'sub', 'nobr'
]);

/** 成对但需要吃掉内容的标签。 */
const DROPPED_TAGS = new Set(['flash', 'audio', 'video', 'iframe']);

export function ubbToMarkdown(input: string, options: UbbOptions): string {
  if (!input) {
    return '';
  }
  const nodes = parse(normalizeNewlines(input));
  const rendered = renderNodes(nodes, { quoteDepth: 0, options });
  return tidy(rendered);
}

/** Markdown 正文（contentType=1）只做图片处理，其余原样保留。 */
export function markdownContent(input: string, options: UbbOptions): string {
  const text = normalizeNewlines(input);
  if (!options.showImages) {
    return tidy(text.replace(/!\[[^\]]*\]\([^)]*\)/g, '[图片]'));
  }
  const rewriteUrl = options.rewriteUrl;
  if (!rewriteUrl) {
    return tidy(text);
  }
  return tidy(text.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_match, alt: string, url: string) => `![${alt}](${rewriteUrl(url)})`));
}

function normalizeNewlines(value: string): string {
  return value.replace(/\r\n?/g, '\n');
}

// ---------- 解析 ----------

function parse(input: string): Node[] {
  const root: TagNode = { type: 'tag', name: '#root', arg: '', children: [] };
  const stack: TagNode[] = [root];
  let cursor = 0;

  TAG_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TAG_RE.exec(input))) {
    const [full, slash, rawName, arg] = match;
    const name = rawName.toLowerCase();
    const start = match.index;

    if (start > cursor) {
      pushText(stack[stack.length - 1], input.slice(cursor, start));
    }

    if (!slash && RAW_TAGS.has(name)) {
      const closeIndex = findClose(input, name, TAG_RE.lastIndex);
      const end = closeIndex === -1 ? input.length : closeIndex;
      stack[stack.length - 1].children.push({ type: 'raw', tag: name, value: input.slice(TAG_RE.lastIndex, end) });
      cursor = closeIndex === -1 ? input.length : end + `[/${name}]`.length;
      TAG_RE.lastIndex = cursor;
      continue;
    }

    if (slash) {
      // 必须从栈顶往下找：引用套引用时，从底往上找会把内外两层一起关掉，
      // 多出来的那个 [/quote] 就会漏成正文。
      let depth = -1;
      for (let index = stack.length - 1; index > 0; index -= 1) {
        if (stack[index].name === name) {
          depth = index;
          break;
        }
      }
      if (depth > 0) {
        // 闭合到最近的同名标签，中间没闭合的标签就地收束。
        stack.length = depth;
      } else {
        pushText(stack[stack.length - 1], full);
      }
    } else if (isSelfClosing(name, input, TAG_RE.lastIndex)) {
      stack[stack.length - 1].children.push({ type: 'tag', name, arg: arg ?? '', children: [] });
    } else {
      const node: TagNode = { type: 'tag', name, arg: arg ?? '', children: [] };
      stack[stack.length - 1].children.push(node);
      stack.push(node);
    }
    cursor = TAG_RE.lastIndex;
  }

  if (cursor < input.length) {
    pushText(stack[stack.length - 1], input.slice(cursor));
  }
  return root.children;
}

function pushText(parent: TagNode, value: string): void {
  if (!value) {
    return;
  }
  const last = parent.children[parent.children.length - 1];
  if (last && last.type === 'text') {
    last.value += value;
  } else {
    parent.children.push({ type: 'text', value });
  }
}

function findClose(input: string, name: string, from: number): number {
  return input.toLowerCase().indexOf(`[/${name}]`, from);
}

/** 表情、`[*]`、以及后面根本没有闭合标签的，都按自闭合处理。 */
function isSelfClosing(name: string, input: string, from: number): boolean {
  if (name === 'br' || name === 'hr' || /^em/i.test(name)) {
    return true;
  }
  return findClose(input, name, from) === -1;
}

// ---------- 渲染 ----------

interface RenderContext {
  quoteDepth: number;
  options: UbbOptions;
}

function renderNodes(nodes: Node[], ctx: RenderContext): string {
  return nodes.map(node => renderNode(node, ctx)).join('');
}

function renderNode(node: Node, ctx: RenderContext): string {
  if (node.type === 'text') {
    return escapeMarkdown(node.value);
  }
  if (node.type === 'raw') {
    const body = node.value.replace(/^\n+|\n+$/g, '');
    const fence = body.includes('```') ? '~~~' : '```';
    return `\n\n${fence}\n${body}\n${fence}\n\n`;
  }

  const inner = () => renderNodes(node.children, ctx);
  const plain = () => stripMarkdown(renderNodes(node.children, ctx));

  switch (node.name) {
    case 'b':
    case 'strong':
      return wrapInline(inner(), '**');
    case 'i':
    case 'em':
      return wrapInline(inner(), '*');
    case 'u':
      return inner();
    case 'del':
    case 's':
    case 'strike':
      return wrapInline(inner(), '~~');
    case 'br':
      return '\n';
    case 'hr':
      return '\n\n---\n\n';
    case 'url':
    case 'link': {
      const label = inner().trim();
      const href = (node.arg || label).trim();
      if (!href) {
        return label;
      }
      return label && label !== href ? `[${label}](${encodeHref(href)})` : `<${href}>`;
    }
    case 'img':
    case 'image': {
      const src = (plain() || node.arg).trim();
      if (!src) {
        return '';
      }
      return ctx.options.showImages ? `![](${encodeHref(rewrite(src, ctx))})` : '[图片]';
    }
    case 'upload':
    case 'attachment': {
      const src = (plain() || node.arg).trim();
      return src ? `[附件](${encodeHref(rewrite(src, ctx))})` : '[附件]';
    }
    case 'quote':
    case 'quotex': {
      const body = renderNodes(node.children, { ...ctx, quoteDepth: ctx.quoteDepth + 1 });
      return `\n\n${blockquote(tidy(body))}\n\n`;
    }
    case 'list':
    case 'ul':
    case 'ol':
      return `\n\n${inner().trim()}\n\n`;
    case 'li':
      return `\n- ${inner().trim()}`;
    case 'table':
    case 'tbody':
      return `\n\n${inner().trim()}\n\n`;
    case 'tr':
      return `\n${inner().trim()}`;
    case 'td':
    case 'th':
      return `${inner().trim()} | `;
    default:
      if (/^em/i.test(node.name) && !node.children.length) {
        return '';
      }
      if (DROPPED_TAGS.has(node.name)) {
        return `[${node.name}]`;
      }
      if (TRANSPARENT_TAGS.has(node.name)) {
        return inner();
      }
      // 不认识的成对标签：脱掉外壳，内容照留。
      return inner();
  }
}

/** 行内强调不能包住换行，否则 Markdown 渲染会断掉。 */
function wrapInline(value: string, marker: string): string {
  const match = value.match(/^(\s*)([\s\S]*?)(\s*)$/);
  if (!match || !match[2]) {
    return value;
  }
  const [, lead, body, trail] = match;
  if (body.includes('\n')) {
    return body
      .split('\n')
      .map(line => (line.trim() ? `${marker}${line.trim()}${marker}` : line))
      .join('\n');
  }
  return `${lead}${marker}${body}${marker}${trail}`;
}

function blockquote(value: string): string {
  return value
    .split('\n')
    .map(line => (line ? `> ${line}` : '>'))
    .join('\n');
}

function rewrite(url: string, ctx: RenderContext): string {
  return ctx.options.rewriteUrl ? ctx.options.rewriteUrl(url) : url;
}

function encodeHref(href: string): string {
  return href.replace(/\s/g, '%20').replace(/\)/g, '%29');
}

/**
 * 用户读的是源码视图，所以转义要克制到几乎为零：多一个反斜杠就少一分
 * 「这是一份正常文档」的说服力。这里只中和长得像 HTML 标签的片段，
 * 免得它在 Markdown 预览里被整段吞掉；`*` `_` `#` `>` 一律原样保留。
 */
function escapeMarkdown(value: string): string {
  return value.replace(/<(\/?[a-zA-Z][^>\n]*)>/g, '\\<$1>');
}

function stripMarkdown(value: string): string {
  return value.replace(/\\(.)/g, '$1');
}

/** 收敛空行：最多留一个空行，首尾不留。 */
function tidy(value: string): string {
  return value
    .split('\n')
    .map(line => line.replace(/[ \t]+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^\n+/, '')
    .replace(/\n+$/, '');
}
