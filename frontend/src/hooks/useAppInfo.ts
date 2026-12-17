import { useEffect, useState } from 'react';

import type { AppInfo } from '../types';

/** Load the app name, version and data folder from the Electron main process. */
export function useAppInfo(): AppInfo | null {
  const [info, setInfo] = useState<AppInfo | null>(null);

  useEffect(() => {
    const bridge = window.aira;
    if (!bridge) return;
    let active = true;
    void bridge
      .getAppInfo()
      .then((next) => {
        if (active) setInfo(next);
      })
      .catch(() => {
        // Keep the loading state if the bridge fails.
      });
    return () => {
      active = false;
    };
  }, []);

  return info;
}
