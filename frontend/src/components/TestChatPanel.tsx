import { useEffect, useRef, useState, type FormEvent } from 'react';

import { useTestChat } from '../hooks/useTestChat';
import { shortId } from '../lib/format';
import type { BackendStatus } from '../types';

interface TestChatPanelProps {
  status: BackendStatus;
}

const ROLE_LABEL = {
  user: 'You',
  assistant: 'Backend',
  error: 'Error',
} as const;

export default function TestChatPanel({ status }: TestChatPanelProps) {
  const { messages, pending, send } = useTestChat();
  const [draft, setDraft] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  const isConnected = status.state === 'connected';

  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages, pending]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft.trim() || !isConnected) return;
    const text = draft;
    setDraft('');
    void send(text);
  };

  return (
    <section className="chat-panel" aria-label="Test chat">
      <header className="chat-header">
        <div>
          <h2 className="chat-title">Test chat</h2>
          <p className="chat-hint">
            Messages go over one WebSocket to the local Python backend and back. No AI is connected yet.
          </p>
        </div>
      </header>

      <div className="chat-list" ref={listRef} role="log" aria-live="polite">
        {messages.length === 0 ? (
          <div className="chat-empty">
            <p>Send a message like “ping” to test the backend connection.</p>
          </div>
        ) : (
          messages.map((message) => (
            <article key={message.key} className={`chat-message chat-message--${message.role}`}>
              <div className="chat-message__meta">
                <span className="chat-message__role">{ROLE_LABEL[message.role]}</span>
                <span className="chat-message__stamp">
                  <span className="chat-message__id" title={message.requestId}>
                    #{shortId(message.requestId)}
                  </span>
                  <span className="chat-message__time">{message.time}</span>
                </span>
              </div>
              <p className="chat-message__text">{message.text}</p>
            </article>
          ))
        )}
        {pending > 0 && (
          <div className="chat-typing" role="status">
            {pending === 1 ? 'Waiting for the backend...' : `Waiting for ${pending} replies...`}
          </div>
        )}
      </div>

      <form className="chat-form" onSubmit={(event) => void handleSubmit(event)}>
        <input
          className="chat-input"
          type="text"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={isConnected ? 'Type a test message...' : 'Waiting for backend...'}
          aria-label="Test message"
          maxLength={4000}
          disabled={!isConnected}
          autoComplete="off"
        />
        <button type="submit" className="btn btn--primary" disabled={!isConnected || !draft.trim()}>
          Send
        </button>
      </form>
    </section>
  );
}
