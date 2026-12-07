// 떠 있는 채팅 창: 어떤 대화 창이 어디에 떠 있었는지 기억했다가 다음 실행 때 되살린다.
// 설정 키 floatWindows에 [{key, x, y, width, height}] JSON으로 저장한다.
import type { Rect } from './windowState.js';

export type FloatWindow = Rect & { key: string };

export const FLOAT_DEFAULT = { width: 380, height: 560 };
export const FLOAT_MIN = { width: 300, height: 360 };

export function parseFloatWindows(raw: string | null): FloatWindow[] {
  if (!raw) return [];
  try {
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    return list
      .filter((f) => f && typeof f.key === 'string' && f.key !== '' && ['x', 'y', 'width', 'height'].every((k) => Number.isFinite(f[k])))
      .map(({ key, x, y, width, height }) => ({ key, x, y, width, height }));
  } catch {
    return [];
  }
}

// 감시 목록에서 빠진(보관·삭제·만료) 대화는 되살리지 않는다
export const pruneFloatWindows = (list: FloatWindow[], liveKeys: Set<string>) => list.filter((f) => liveKeys.has(f.key));

export const removeFloatWindow = (list: FloatWindow[], key: string) => list.filter((f) => f.key !== key);

export const upsertFloatWindow = (list: FloatWindow[], entry: FloatWindow) => [...removeFloatWindow(list, entry.key), entry];
