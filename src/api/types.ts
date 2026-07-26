/**
 * CC98 开放 API 的返回体没有公开 schema，字段随版本小改，所以这里全部按
 * 「可选 + 归一化」处理：宁可显示成空，也不要因为少一个字段整页渲染失败。
 */

export interface RawRecord {
  [key: string]: unknown;
}

export interface Board {
  id: number;
  name: string;
  description: string;
  boardMasters: string[];
  todayCount: number;
  /** 主题数，翻页按它算。 */
  topicCount: number;
  /** 帖子（楼层）总数，只用于展示。 */
  postCount: number;
}

export interface BoardCategory {
  id: number;
  name: string;
  boards: Board[];
}

export interface Topic {
  id: number;
  title: string;
  boardId: number;
  boardName: string;
  userId: number;
  userName: string;
  replyCount: number;
  hitCount: number;
  time: string;
  lastPostTime: string;
  lastPostUser: string;
  tags: string[];
  isAnonymous: boolean;
}

export interface Post {
  id: number;
  topicId: number;
  floor: number;
  content: string;
  /** 0 = UBB，1 = Markdown。 */
  contentType: number;
  userId: number;
  userName: string;
  time: string;
  lastUpdateTime: string;
  lastUpdateAuthor: string;
  likeCount: number;
  dislikeCount: number;
  /** 0 = 未表态，1 = 已赞，2 = 已踩。 */
  likeState: number;
  isDeleted: boolean;
  isAnonymous: boolean;
  /** 是否楼主。CC98 的 floor 从 1 开始，不能用 floor===0 判断。 */
  isLZ: boolean;
}

/** 提交给 `PUT /post/{id}/like` 的动作：赞 / 踩 / 取消。 */
export type LikeAction = 1 | 2 | 3;

export interface LikeState {
  likeCount: number;
  dislikeCount: number;
  /** 0 = 从未表态，1 = 已赞，2 = 已踩，3 = 表过又取消。0 和 3 都算中立。 */
  likeState: number;
}

export function isNeutral(likeState: number): boolean {
  return likeState !== 1 && likeState !== 2;
}

export interface NotificationItem {
  id: number;
  topicId: number;
  postId: number;
  /** 部分通知带楼层，能直接算出目标页；缺失时按第 1 页打开。 */
  floor: number;
  title: string;
  content: string;
  userName: string;
  time: string;
  isRead: boolean;
}

export interface UserProfile {
  id: number;
  name: string;
  postCount: number;
  unreadCount: number;
}

function str(value: unknown, fallback = ''): string {
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return fallback;
}

function int(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.trunc(value);
  }
  if (typeof value === 'string') {
    const parsed = Number.parseInt(value, 10);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return fallback;
}

function bool(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function pick(raw: RawRecord, ...names: string[]): unknown {
  for (const name of names) {
    if (raw[name] !== undefined && raw[name] !== null) {
      return raw[name];
    }
  }
  return undefined;
}

function strList(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return typeof value === 'string' && value ? [value] : [];
  }
  return value.map(item => str(item)).filter(Boolean);
}

export function toBoard(raw: RawRecord): Board {
  return {
    id: int(pick(raw, 'id', 'boardId')),
    name: str(pick(raw, 'name', 'boardName'), '未命名版面'),
    description: str(pick(raw, 'description', 'bigPaper')),
    boardMasters: strList(pick(raw, 'boardMasters', 'masters')),
    todayCount: int(pick(raw, 'todayCount')),
    topicCount: int(pick(raw, 'topicCount')),
    postCount: int(pick(raw, 'postCount'))
  };
}

export function toBoardCategory(raw: RawRecord): BoardCategory {
  const boards = Array.isArray(raw.boards) ? raw.boards : [];
  return {
    id: int(pick(raw, 'id')),
    name: str(pick(raw, 'name'), '未分类'),
    boards: boards.map(item => toBoard(item as RawRecord))
  };
}

export function toTopic(raw: RawRecord): Topic {
  // tag1 / tag2 在列表接口里是数字 id，只有带 Name 的字段才是人能看懂的标签。
  const tags = [str(pick(raw, 'tag1Name')), str(pick(raw, 'tag2Name'))]
    .filter(tag => tag && tag !== '0' && !/^\d+$/.test(tag));
  return {
    id: int(pick(raw, 'id', 'topicId')),
    title: str(pick(raw, 'title'), '(无标题)'),
    boardId: int(pick(raw, 'boardId')),
    boardName: str(pick(raw, 'boardName')),
    userId: int(pick(raw, 'userId', 'authorUserId')),
    // 首页十大用的是 authorName / authorUserId，和其它列表接口不一样。
    userName: str(pick(raw, 'userName', 'authorName'), '匿名'),
    replyCount: int(pick(raw, 'replyCount')),
    hitCount: int(pick(raw, 'hitCount', 'viewCount')),
    time: str(pick(raw, 'time', 'createTime')),
    lastPostTime: str(pick(raw, 'lastPostTime')),
    lastPostUser: str(pick(raw, 'lastPostUser')),
    tags,
    isAnonymous: bool(pick(raw, 'isAnonymous'))
  };
}

export function toPost(raw: RawRecord): Post {
  return {
    id: int(pick(raw, 'id', 'postId')),
    topicId: int(pick(raw, 'topicId')),
    floor: int(pick(raw, 'floor')),
    content: str(pick(raw, 'content')),
    contentType: int(pick(raw, 'contentType')),
    userId: int(pick(raw, 'userId')),
    userName: str(pick(raw, 'userName'), '匿名'),
    time: str(pick(raw, 'time', 'createTime')),
    lastUpdateTime: str(pick(raw, 'lastUpdateTime')),
    lastUpdateAuthor: str(pick(raw, 'lastUpdateAuthor')),
    likeCount: int(pick(raw, 'likeCount')),
    dislikeCount: int(pick(raw, 'dislikeCount')),
    likeState: int(pick(raw, 'likeState')),
    isDeleted: bool(pick(raw, 'isDeleted')),
    isAnonymous: bool(pick(raw, 'isAnonymous')),
    isLZ: bool(pick(raw, 'isLZ'))
  };
}

export function toLikeState(raw: RawRecord): LikeState {
  return {
    likeCount: int(pick(raw, 'likeCount')),
    dislikeCount: int(pick(raw, 'dislikeCount')),
    likeState: int(pick(raw, 'likeState'))
  };
}

export function toNotification(raw: RawRecord): NotificationItem {
  // 回复 / @ 通知本身不带标题和作者，这些信息藏在 postBasicInfo 里。
  const basic = (raw.postBasicInfo && typeof raw.postBasicInfo === 'object' ? raw.postBasicInfo : {}) as RawRecord;
  return {
    id: int(pick(raw, 'id')),
    topicId: int(pick(raw, 'topicId')),
    postId: int(pick(raw, 'postId')) || int(pick(basic, 'id')),
    floor: int(pick(raw, 'floor')) || int(pick(basic, 'floor')),
    title: str(pick(raw, 'title', 'topicTitle')),
    content: str(pick(raw, 'content')),
    userName: str(pick(raw, 'userName', 'replierName', 'atUserName')) || str(pick(basic, 'userName')),
    time: str(pick(raw, 'time', 'createTime', 'notifyTime')),
    isRead: bool(pick(raw, 'isRead'))
  };
}

export function toUserProfile(raw: RawRecord): UserProfile {
  return {
    id: int(pick(raw, 'id')),
    name: str(pick(raw, 'name', 'userName'), '未知用户'),
    postCount: int(pick(raw, 'postCount')),
    unreadCount: int(pick(raw, 'unreadCount'))
  };
}
