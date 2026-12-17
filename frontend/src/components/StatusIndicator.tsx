import { useEffect, useState } from 'react';

import type { BackendStatus } from '../types';

interface StatusIndicatorProps {
  status: BackendStatus;
}

interface PingState {
  kind: 'idle' | 'sending' | 'ok' | 'fail';
  text: string;
}

const STATE_LABEL: Record<BackendStatus['state'], string> = {
  starting: 'Starting',
  connected: 'Connected',
  reconnecting: 'Reconnecting',
  disconnected: 'Disconnected',
};

export default function StatusIndicator({ status }: StatusIndicatorProps) {
  const [ping, setPing] = useState<PingState>({ kind: 'idle', text: '' });
  const [restarting, setRestarting] = useState(false);

  useEffect(() => {
    if (status.state !== 'connected') {
      setPing({ kind: 'idle', text: '' });
    }
  }, [status.state]);

  const handlePing = async () => {
    const bridge = window.aira;
    if (!bridge) return;
    setPing({ kind: 'sending', text: 'Pinging backend...' });
    try {
      const result = await bridge.pingBackend();
      if (result.ok) {
        setPing({
          kind: 'ok',
          text: `Backend replied in ${result.latencyMs ?? 0} ms (${result.app ?? ''} ${result.version ?? ''})`.trim(),
        });
      } else {
        setPing({ kind: 'fail', text: result.error ?? 'Ping failed' });
      }
    } catch (error) {
      setPing({ kind: 'fail', text: error instanceof Error ? error.message : 'Ping failed' });
    }
  };

  const handleRestart = async () => {
    const bridge = window.aira;
    if (!bridge) return;
    setRestarting(true);
    try {
      await bridge.restartBackend();
    } catch {
      // The status listener shows the result.
    } finally {
      setRestarting(false);
    }
  };

  const isConnected = status.state === 'connected';
  const canRestart = status.state === 'disconnected' || status.state === 'reconnecting';

  return (
    <div className="status-panel">
      <div className={`status-row status-row--${status.state}`}>
        <span className="status-dot" aria-hidden="true" />
        <div className="status-text">
          <span className="status-label">{STATE_LABEL[status.state]}</span>
          {status.reason && <span className="status-reason">{status.reason}</span>}
        </div>
      </div>

      <div className="status-actions">
        <button
          type="button"
          className="btn btn--secondary"
          onClick={() => void handlePing()}
          disabled={!isConnected || ping.kind === 'sending'}
        >
          {ping.kind === 'sending' ? 'Pinging...' : 'Ping backend'}
        </button>
        {canRestart && (
          <button
            type="button"
            className="btn btn--ghost"
            onClick={() => void handleRestart()}
            disabled={restarting}
          >
            {restarting ? 'Restarting...' : 'Restart backend'}
          </button>
        )}
      </div>

      {ping.text && (
        <p className={`ping-result ping-result--${ping.kind}`} role="status">
          {ping.text}
        </p>
      )}
    </div>
  );
}
