import { shortId } from '../lib/format';
import type { ChatTurn } from '../types';

interface ChatTurnViewProps {
  name: string;
  turn: ChatTurn;
  onRetry: (key: string) => void;
}

/** One user bubble plus the assistant area: thinking dots, reply bubble or error line. */
export default function ChatTurnView({ name, turn, onRetry }: ChatTurnViewProps) {
  return (
    <div className="turn">
      <article className="bubble bubble--user">
        <span className="bubble__role">You</span>
        <p className="bubble__text">{turn.text}</p>
        <div className="bubble__meta">
          <span className="bubble__id" title={`Request ${turn.requestId}`}>
            #{shortId(turn.requestId)}
          </span>
          <span className="bubble__time">{turn.userTime}</span>
        </div>
      </article>

      {turn.status === 'pending' && (
        <div className="bubble bubble--assistant bubble--thinking" role="status" aria-label={`${name} is thinking`}>
          <span className="bubble__role">{name}</span>
          <span className="thinking-dots" aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
        </div>
      )}

      {turn.status === 'replied' && turn.reply && (
        <article className="bubble bubble--assistant" aria-label={`${name} reply`}>
          <span className="bubble__role">{name}</span>
          <p className="bubble__text">{turn.reply.text}</p>
          <div className="bubble__meta">
            <span className="bubble__id" title={`Request ${turn.reply.requestId}`}>
              #{shortId(turn.reply.requestId)}
            </span>
            <span className="bubble__time">{turn.reply.time}</span>
          </div>
        </article>
      )}

      {turn.status === 'error' && turn.error && (
        <div className="chat-error" role="alert">
          <span className="chat-error__icon" aria-hidden="true">
            !
          </span>
          <div className="chat-error__body">
            <p className="chat-error__text">{turn.error.message}</p>
            <div className="chat-error__meta">
              <button
                type="button"
                className="chat-error__retry"
                onClick={() => onRetry(turn.key)}
              >
                Retry
              </button>
              <span className="bubble__id" title={`Request ${turn.error.requestId}`}>
                #{shortId(turn.error.requestId)}
              </span>
              <span className="bubble__time">{turn.error.time}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
