import { useCallback, useRef, useState } from 'react';

import { formatClock } from '../lib/format';
import { parseSendResult } from '../lib/validation';
import type { ChatMessage } from '../types';

/**
 * Test chat state. Sends text through the preload bridge and keeps messages visible.
 * Several messages can be in flight at the same time; each one carries its own request id.
 */
export function useTestChat() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [pending, setPending] = useState(0);
  const counter = useRef(0);

  const append = useCallback(
    (role: ChatMessage['role'], text: string, requestId: string, ts: string) => {
      counter.current += 1;
      const key = `msg-${counter.current}`;
      const time = formatClock(ts) || formatClock(new Date().toISOString());
      setMessages((previous) => [...previous, { key, role, text, requestId, time }]);
    },
    [],
  );

  const send = useCallback(
    async (raw: string): Promise<void> => {
      const text = raw.trim();
      const bridge = window.aira;
      if (!text || !bridge) return;

      const requestId = crypto.randomUUID();
      const sentAt = new Date().toISOString();
      append('user', text, requestId, sentAt);
      setPending((count) => count + 1);

      try {
        const rawResult: unknown = await bridge.sendMessage(text, requestId);
        const result = parseSendResult(rawResult);
        if (!result) {
          append('error', 'The app returned an invalid reply.', requestId, new Date().toISOString());
        } else if (result.ok && typeof result.reply === 'string') {
          append('assistant', result.reply, result.requestId, result.ts);
        } else {
          const code = result.errorCode ? ` (${result.errorCode})` : '';
          append('error', `${result.error ?? 'No reply from backend'}${code}`, result.requestId, result.ts);
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Request failed';
        append('error', message, requestId, new Date().toISOString());
      } finally {
        setPending((count) => Math.max(0, count - 1));
      }
    },
    [append],
  );

  return { messages, pending, send };
}
