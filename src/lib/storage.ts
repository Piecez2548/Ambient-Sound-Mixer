import { useEffect, useRef, useState } from 'react';

// localStorage can throw (private mode, blocked storage) — never let that break the app.
export const storage = {
  get<T>(key: string): T | undefined {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? undefined : (JSON.parse(raw) as T);
    } catch {
      return undefined;
    }
  },
  set(key: string, value: unknown) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* ignore */
    }
  },
  remove(key: string) {
    try {
      localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
  },
};

// Cloud sync hooks in here: it hears about values the user changed, and can
// push values from the cloud into the live React state.
type WriteListener = (key: string) => void;
const writeListeners = new Set<WriteListener>();
const remoteSubscribers = new Map<string, Set<(value: unknown, sibling?: boolean) => void>>();

/** Called after the user changes a persisted value on this device. */
export function onLocalWrite(listener: WriteListener) {
  writeListeners.add(listener);
  return () => void writeListeners.delete(listener);
}

/** Store a value that came from another device and update any mounted state using it. */
export function applyRemote(key: string, value: unknown) {
  storage.set(key, value);
  remoteSubscribers.get(key)?.forEach((fn) => fn(value));
}

/**
 * State kept in localStorage (and synced, for sync keys). `initial` may be a function (only run
 * when nothing is stored). `save` picks what gets stored, e.g. leaving out local files.
 */
export function usePersistentState<T>(key: string, initial: T | (() => T), save?: (value: T) => T) {
  const [value, setValue] = useState<T>(() => {
    const stored = storage.get<T>(key);
    if (stored !== undefined) return stored;
    return typeof initial === 'function' ? (initial as () => T)() : initial;
  });
  const saveRef = useRef(save);
  saveRef.current = save;
  const previous = useRef(value);
  const fromRemote = useRef(false);
  const self = useRef<((value: unknown, sibling?: boolean) => void) | null>(null);

  useEffect(() => {
    const subs = remoteSubscribers.get(key) ?? new Set();
    remoteSubscribers.set(key, subs);
    // `sibling`: another component using the same key changed it here; it already stored it.
    const fn = (v: unknown, sibling = false) => {
      if (Object.is(previous.current, v)) return; // same primitive: no render, no flag
      if (sibling) previous.current = v as T;
      else fromRemote.current = true;
      setValue(v as T);
    };
    self.current = fn;
    subs.add(fn);
    return () => void subs.delete(fn);
  }, [key]);

  useEffect(() => {
    if (Object.is(previous.current, value)) return; // first render: nothing changed
    previous.current = value;
    storage.set(key, saveRef.current ? saveRef.current(value) : value);
    if (fromRemote.current) {
      fromRemote.current = false;
      return;
    }
    remoteSubscribers.get(key)?.forEach((fn) => fn !== self.current && fn(value, true));
    writeListeners.forEach((fn) => fn(key));
  }, [key, value]);

  return [value, setValue] as const;
}
