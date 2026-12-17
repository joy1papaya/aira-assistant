import { useEffect, useState } from 'react';

import { parseBackendStatus } from '../lib/validation';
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
        const parsed = parseBackendStatus(next);
        if (active && parsed) setStatus(parsed);
      })
      .catch(() => {
        // The status event listener below will update the state.
      });
    const unsubscribe = bridge.onBackendStatus((next) => {
      const parsed = parseBackendStatus(next);
      if (active && parsed) setStatus(parsed);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  return status;
}
