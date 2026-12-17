import ChatTurnView from './ChatTurnView';
import { useChatScroll } from '../hooks/useChatScroll';
import type { ChatTurn } from '../types';

interface MessageListProps {
  name: string;
  turns: ChatTurn[];
  onRetry: (key: string) => void;
}

/** Scrollable message list with the empty state and the jump-to-latest button. */
export default function MessageList({ name, turns, onRetry }: MessageListProps) {
  const { listRef, atBottom, onScroll, jumpToLatest } = useChatScroll(turns);

  return (
    <div className="chat-body">
      <div
        className="chat-list"
        ref={listRef}
        onScroll={onScroll}
        role="log"
        aria-live="polite"
        aria-label="Messages"
      >
        {turns.length === 0 ? (
          <div className="chat-empty">
            <p className="chat-empty__title">No messages yet</p>
            <p className="chat-empty__hint">Type a message below and press Enter.</p>
          </div>
        ) : (
          turns.map((turn) => (
            <ChatTurnView key={turn.key} name={name} turn={turn} onRetry={onRetry} />
          ))
        )}
      </div>

      {!atBottom && turns.length > 0 && (
        <button
          type="button"
          className="jump-btn"
          onClick={jumpToLatest}
          aria-label="Jump to latest message"
        >
          <span aria-hidden="true">↓</span> Latest
        </button>
      )}
    </div>
  );
}
