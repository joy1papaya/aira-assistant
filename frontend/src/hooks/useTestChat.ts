import { useCallback, useRef, useState } from 'react';

import type { ChatMessage } from '../types';

function nowLabel(): string {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/** Test chat state: sends text through the bridge and keeps the messages visible. */
export function useTestChat() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [sending, setSending] = useState(false);
  const counter = useRef(0);

  const nextId = useCallback(() => {
    counter.current += 1;
    return `msg-${counter.current}`;
  }, []);

  const append = useCallback((role: ChatMessage['role'], text: string) => {
    setMessages((previous) => [...previous, { id: nextId(), role, text, time: nowLabel() }]);
  }, [nextId]);

  const send = useCallback(
    async (raw: string): Promise<boolean> => {
      const text = raw.trim();
      const bridge = window.aira;
      if (!text || sending || !bridge) return false;

      setSending(true);
      append('user', text);
      try {
        const result = await bridge.sendMessage(text);
        if (result.ok && result.reply) {
          append('assistant', result.reply);
        } else {
          append('error', result.error ?? 'No reply from backend');
        }
      } catch (error) {
        append('error', error instanceof Error ? error.message : 'Request failed');
      } finally {
        setSending(false);
      }
      return true;
    },
    [append, sending],
  );

  return { messages, sending, send };
}
