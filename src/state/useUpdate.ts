import { useEffect, useState } from 'react';

type RetryResult = 'installing' | 'latest' | 'error';

interface Bridge {
  getUpdate?: () => Promise<string | null>;
  onUpdateReady?: (cb: (version: string) => void) => () => void;
  installUpdate?: () => void;
  getUpdateFailed?: () => Promise<string | null>;
  onUpdateFailed?: (cb: (version: string) => void) => () => void;
  dismissUpdateFailed?: () => void;
  retryUpdate?: () => Promise<RetryResult>;
}

/** Where the installer can be downloaded by hand when the update in the app doesn't go through. */
export const RELEASES_URL = 'https://github.com/Piecez2548/Ambient-Sound-Mixer/releases/latest';

const bridge = () => (window as any).ambient as Bridge | undefined;

/**
 * Windows app only: a new version has been downloaded and can be installed with a restart,
 * or the last update didn't install (`failed` is the version it should have brought).
 */
export function useUpdate() {
  const [version, setVersion] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    const b = bridge();
    if (!b?.onUpdateReady) return;
    let alive = true;
    // It may have finished downloading before this window opened.
    b.getUpdate?.().then((v) => alive && v && setVersion(v)).catch(() => {});
    b.getUpdateFailed?.().then((v) => alive && v && setFailed(v)).catch(() => {});
    const off = b.onUpdateReady(setVersion);
    const offFailed = b.onUpdateFailed?.((v) => {
      setVersion(null);
      setFailed(v);
    });
    return () => {
      alive = false;
      off();
      offFailed?.();
    };
  }, []);

  const dismiss = () => {
    setFailed(null);
    bridge()?.dismissUpdateFailed?.();
  };

  /** Downloads the update again and installs it; the app closes if that works. */
  const retry = async (): Promise<RetryResult> => {
    setFailed(null);
    setRetrying(true);
    try {
      return (await bridge()?.retryUpdate?.()) ?? 'error';
    } catch {
      return 'error';
    } finally {
      setRetrying(false);
    }
  };

  return { version, install: () => bridge()?.installUpdate?.(), failed, retrying, retry, dismiss };
}

export type UpdateState = ReturnType<typeof useUpdate>;
