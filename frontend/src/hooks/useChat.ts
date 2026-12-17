import { useCallback, useRef, useState } from 'react';

import { describeError } from '../lib/errors';
import { formatClock } from '../lib/format';
import { parseClearResult, parseSendResult } from '../lib/validation';
import type { ChatTurn } from '../types';

const MAX_MESSAGE_LENGTH = 4000;

function nowClock(): string {
  return formatClock(new Date().toISOString()) || '--:--';
}

/** Apply a change to one turn, only if the turn still exists with this request id. */
function updateTurn(
  turns: ChatTurn[],
  key: string,
  requestId: string,
  patch: Partial<ChatTurn>,
): ChatTurn[] {
  let changed = false;
  const next = turns.map((turn) => {
    if (turn.key !== key || turn.requestId !== requestId) return turn;
    changed = true;
    return { ...turn, ...patch };
  });
  return changed ? next : turns;
}

/**
 * Conversation state for the chat screen.
 * Each user message becomes one turn. A turn is pending while its request waits,
 * then holds the assistant reply or a short error with a retry option.
 */
export function useChat(connected: boolean) {
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [clearing, setClearing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const counter = useRef(0);
  const pendingTexts = useRef(new Set<string>());

  const runAttempt = useCallback(async (key: string, text: string, requestId: string) => {
    const bridge = window.aira;
    if (!bridge) return;
    pendingTexts.current.add(text);
    try {
      const raw: unknown = await bridge.sendMessage(text, requestId);
      const result = parseSendResult(raw);
      if (!result) {
        setTurns((previous) =>
          updateTurn(previous, key, requestId, {
            status: 'error',
            error: {
              message: 'The app returned an invalid reply.',
              requestId,
              time: nowClock(),
            },
          }),
        );
      } else if (result.ok && typeof result.reply === 'string') {
        const replyText = result.reply;
        setTurns((previous) =>
          updateTurn(previous, key, requestId, {
            status: 'replied',
            reply: {
              text: replyText,
              requestId: result.requestId,
              time: formatClock(result.ts) || nowClock(),
            },
          }),
        );
      } else {
        setTurns((previous) =>
          updateTurn(previous, key, requestId, {
            status: 'error',
            error: {
              message: describeError(result.errorCode, result.error),
              requestId: result.requestId,
              time: formatClock(result.ts) || nowClock(),
            },
          }),
        );
      }
    } catch {
      setTurns((previous) =>
        updateTurn(previous, key, requestId, {
          status: 'error',
          error: {
            message: 'The app could not complete the request.',
            requestId,
            time: nowClock(),
          },
        }),
      );
    } finally {
      pendingTexts.current.delete(text);
    }
  }, []);

  /** Send one message. Returns false when nothing was sent (empty, offline or a duplicate). */
  const send = useCallback(
    (raw: string): boolean => {
      const text = raw.trim();
      const bridge = window.aira;
      if (!bridge || !connected || !text || text.length > MAX_MESSAGE_LENGTH) return false;
      if (pendingTexts.current.has(text)) return false;

      counter.current += 1;
      const key = `turn-${counter.current}`;
      const requestId = crypto.randomUUID();
      setTurns((previous) => [
        ...previous,
        { key, text, userTime: nowClock(), requestId, status: 'pending' },
      ]);
      setNotice(null);
      void runAttempt(key, text, requestId);
      return true;
    },
    [connected, runAttempt],
  );

  /** Resend a failed turn with the same text and a new request id. */
  const retry = useCallback(
    (key: string): void => {
      const turn = turns.find((item) => item.key === key);
      if (!turn || turn.status !== 'error' || !window.aira) return;
      if (pendingTexts.current.has(turn.text)) return;

      const requestId = crypto.randomUUID();
      setTurns((previous) =>
        updateTurn(previous, key, turn.requestId, {
          status: 'pending',
          requestId,
          reply: undefined,
          error: undefined,
        }),
      );
      setNotice(null);
      void runAttempt(key, turn.text, requestId);
    },
    [turns, runAttempt],
  );

  /** Clear the conversation on screen and ask the backend to clear its session list. */
  const clear = useCallback(async (): Promise<void> => {
    if (clearing) return;
    const hadTurns = turns.length > 0;
    setTurns([]);
    pendingTexts.current.clear();
    if (!hadTurns) return;

    const bridge = window.aira;
    if (!bridge) return;
    if (!connected) {
      setNotice('Cleared on screen. The backend is not connected, so its session list was not cleared.');
      return;
    }

    setClearing(true);
    try {
      const raw: unknown = await bridge.clearChat(crypto.randomUUID());
      const result = parseClearResult(raw);
      if (!result || !result.ok) {
        setNotice(
          `Cleared on screen. The backend session was not cleared: ${describeError(
            result?.errorCode,
            result?.error,
          )}`,
        );
      } else {
        setNotice(null);
      }
    } catch {
      setNotice('Cleared on screen. The backend session could not be cleared.');
    } finally {
      setClearing(false);
    }
  }, [clearing, connected, turns.length]);

  return { turns, clearing, notice, send, retry, clear };
}
