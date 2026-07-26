import { Route, parseCc98Link } from '../model/route';

export interface LinkSpan {
  line: number;
  start: number;
  end: number;
  route: Route;
  tooltip?: string;
}

/** 一层楼在文档里的锚点，赞踩 / 引用都靠它定位。 */
export interface PostAnchor {
  line: number;
  postId: number;
  topicId: number;
  floor: number;
  userName: string;
  likeCount: number;
  dislikeCount: number;
  likeState: number;
}

export interface RenderedDocument {
  text: string;
  route: Route;
  title: string;
  links: LinkSpan[];
  posts: PostAnchor[];
  /** 帖子页专用：便于「收藏」「在浏览器打开」等命令直接拿到上下文。 */
  topicId?: number;
  boardId?: number;
  boardName?: string;
  fetchedAt: number;
}

export type Segment = string | { label: string; route: Route; tooltip?: string };

/**
 * 一边拼文本一边记录链接位置。渲染完成后 LinkProvider / CodeLensProvider
 * 直接读这些坐标，不需要再对成品文本做正则回扫。
 */
export class DocBuilder {
  private readonly lines: string[] = [];
  readonly links: LinkSpan[] = [];
  readonly posts: PostAnchor[] = [];

  get lineCount(): number {
    return this.lines.length;
  }

  /** 写一行；对象段落会被登记成可点击链接。 */
  push(...segments: Segment[]): number {
    const lineIndex = this.lines.length;
    let text = '';
    for (const segment of segments) {
      if (typeof segment === 'string') {
        text += segment;
        continue;
      }
      const start = text.length;
      text += segment.label;
      this.links.push({
        line: lineIndex,
        start,
        end: text.length,
        route: segment.route,
        ...(segment.tooltip ? { tooltip: segment.tooltip } : {})
      });
    }
    this.lines.push(text);
    return lineIndex;
  }

  /**
   * 写一段可能含换行的正文。正文里指向 CC98 的 Markdown 链接会被摘掉语法、
   * 只留下文字，并登记成站内跳转 —— 引用块里的「查看原帖」因此变成
   * Ctrl+点击就能跳的编辑器内链接，源码里也不会留下裸 URL。
   */
  pushBlock(text: string): void {
    if (!text) {
      return;
    }
    for (const line of text.split('\n')) {
      this.lines.push(this.absorbLinks(line, this.lines.length));
    }
  }

  private absorbLinks(raw: string, lineIndex: number): string {
    if (!raw.includes('](')) {
      return raw;
    }
    const pattern = /\[([^\]\n]*)\]\(([^)\s]+)\)/g;
    let result = '';
    let last = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(raw))) {
      const [full, label, target] = match;
      result += raw.slice(last, match.index);
      last = match.index + full.length;
      const route = label ? parseCc98Link(target) : undefined;
      if (route) {
        const start = result.length;
        result += label;
        this.links.push({ line: lineIndex, start, end: result.length, route });
      } else {
        result += full;
      }
    }
    return result + raw.slice(last);
  }

  blank(): void {
    if (this.lines.length && this.lines[this.lines.length - 1] === '') {
      return;
    }
    this.lines.push('');
  }

  anchorPost(anchor: PostAnchor): void {
    this.posts.push(anchor);
  }

  build(): string {
    while (this.lines.length && this.lines[this.lines.length - 1] === '') {
      this.lines.pop();
    }
    return `${this.lines.join('\n')}\n`;
  }
}

export function finish(
  builder: DocBuilder,
  route: Route,
  title: string,
  extra: Pick<RenderedDocument, 'topicId' | 'boardId' | 'boardName'> = {}
): RenderedDocument {
  return {
    text: builder.build(),
    route,
    title,
    links: builder.links,
    posts: builder.posts,
    fetchedAt: Date.now(),
    ...extra
  };
}
