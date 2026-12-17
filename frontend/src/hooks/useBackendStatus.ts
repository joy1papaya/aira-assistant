import { useEffect, useState } from 'react';

import type { BackendStatus } from '../types';

const INITIAL_STATUS: BackendStatus = { state: 'starting', reason: 'Starting backend...' };

/** Follow the backend status from the Electron main process. */
export function useBackendStatus(): BackendStatus {
  const [status, setStatus] = useState<BackendStatus>(INITIAL_STATUS);

  useEffect(() => {
    const bridge = window.aira;
    if (!bridge) return;
    let active = true;
    void bridge
      .getBackendStatus()
      .then((next) => {
        if (active) setStatus(next);
      })
      .catch(() => {
        // The status event listener below will update the state.
      });
    const unsubscribe = bridge.onBackendStatus((next) => setStatus(next));
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  return status;
}
