import ChatHeader from './ChatHeader';
import Composer from './Composer';
import MessageList from './MessageList';
import { useChat } from '../hooks/useChat';
import type { BackendStatus } from '../types';

interface ChatPanelProps {
  name: string;
  status: BackendStatus;
}

/** Modern chat screen: header with Clear, message list, composer. */
export default function ChatPanel({ name, status }: ChatPanelProps) {
  const connected = status.state === 'connected';
  const { turns, clearing, notice, send, retry, clear } = useChat(connected);

  return (
    <section className="chat-panel" aria-label={`Chat with ${name}`}>
      <ChatHeader
        name={name}
        canClear={turns.length > 0}
        clearing={clearing}
        onClear={() => void clear()}
      />
      {notice && (
        <p className="chat-notice" role="status">
          {notice}
        </p>
      )}
      <MessageList name={name} turns={turns} onRetry={retry} />
      <Composer name={name} connected={connected} onSend={send} />
    </section>
  );
}
