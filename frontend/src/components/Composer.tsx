import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';

const MAX_MESSAGE_LENGTH = 4000;
const MAX_TEXTAREA_HEIGHT_PX = 132;
const COUNTER_THRESHOLD = 400;

interface ComposerProps {
  name: string;
  connected: boolean;
  onSend: (text: string) => boolean;
}

/** Auto-growing message box. Enter sends, Shift+Enter adds a new line. */
export default function Composer({ name, connected, onSend }: ComposerProps) {
  const [draft, setDraft] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const length = draft.length;
  const remaining = MAX_MESSAGE_LENGTH - length;
  const canSend = connected && draft.trim().length > 0 && length <= MAX_MESSAGE_LENGTH;

  useLayoutEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(textarea.scrollHeight, MAX_TEXTAREA_HEIGHT_PX)}px`;
  }, [draft]);

  const submit = () => {
    if (!canSend) return;
    if (onSend(draft)) setDraft('');
    textareaRef.current?.focus();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  };

  return (
    <form
      className="composer"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <div className="composer__row">
        <textarea
          ref={textareaRef}
          className="chat-input"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={connected ? `Message ${name}...` : 'Waiting for backend connection...'}
          aria-label={`Message ${name}`}
          rows={1}
          maxLength={MAX_MESSAGE_LENGTH}
          disabled={!connected}
          autoComplete="off"
          autoFocus
        />
        <button type="submit" className="btn btn--primary composer__send" disabled={!canSend}>
          Send
        </button>
      </div>
      <div className="composer__foot">
        <span className="composer__hint">Enter to send · Shift+Enter for a new line</span>
        {remaining <= COUNTER_THRESHOLD && (
          <span
            className={`composer__count${remaining <= 100 ? ' composer__count--danger' : ' composer__count--warn'}`}
            aria-live="polite"
          >
            {length}/{MAX_MESSAGE_LENGTH}
          </span>
        )}
      </div>
    </form>
  );
}
