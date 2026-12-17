import { useEffect, useState } from 'react';

interface ChatHeaderProps {
  name: string;
  canClear: boolean;
  clearing: boolean;
  onClear: () => void;
}

/** Chat title and the Clear button, with a small inline confirm when there are messages. */
export default function ChatHeader({ name, canClear, clearing, onClear }: ChatHeaderProps) {
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    if (!canClear) setConfirming(false);
  }, [canClear]);

  return (
    <header className="chat-header">
      <div className="chat-header__title">
        <h2 className="chat-title">Chat with {name}</h2>
        <p className="chat-subtitle">Local test replies</p>
      </div>

      {confirming ? (
        <div className="chat-confirm" role="group" aria-label="Confirm clear conversation">
          <span className="chat-confirm__text">Clear all?</span>
          <button
            type="button"
            className="btn btn--danger btn--small"
            onClick={() => {
              setConfirming(false);
              onClear();
            }}
            disabled={clearing}
          >
            Clear
          </button>
          <button
            type="button"
            className="btn btn--ghost btn--small"
            onClick={() => setConfirming(false)}
            disabled={clearing}
          >
            Cancel
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="btn btn--ghost btn--small"
          onClick={() => setConfirming(true)}
          disabled={!canClear || clearing}
        >
          {clearing ? 'Clearing...' : 'Clear'}
        </button>
      )}
    </header>
  );
}
