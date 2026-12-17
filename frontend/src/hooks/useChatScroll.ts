import { useCallback, useLayoutEffect, useRef, useState } from 'react';

const BOTTOM_GAP_PX = 32;

/**
 * Sticky scroll for the message list.
 * - A new user message always scrolls to the newest message.
 * - Replies scroll only while the user is at the bottom.
 * - When the user scrolls up, the view stays where it is.
 */
export function useChatScroll(turns: unknown[]) {
  const listRef = useRef<HTMLDivElement>(null);
  const [atBottom, setAtBottom] = useState(true);
  const stickRef = useRef(true);
  const prevCountRef = useRef(0);

  const onScroll = useCallback(() => {
    const list = listRef.current;
    if (!list) return;
    const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight <= BOTTOM_GAP_PX;
    stickRef.current = nearBottom;
    setAtBottom(nearBottom);
  }, []);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const count = turns.length;
    const grew = count > prevCountRef.current;
    const shrank = count < prevCountRef.current;
    prevCountRef.current = count;

    if (grew || shrank) {
      stickRef.current = true;
      list.scrollTop = list.scrollHeight;
      setAtBottom(true);
      return;
    }
    if (stickRef.current) {
      list.scrollTop = list.scrollHeight;
    }
  }, [turns]);

  const jumpToLatest = useCallback(() => {
    const list = listRef.current;
    if (!list) return;
    stickRef.current = true;
    list.scrollTop = list.scrollHeight;
    setAtBottom(true);
  }, []);

  return { listRef, atBottom, onScroll, jumpToLatest };
}
