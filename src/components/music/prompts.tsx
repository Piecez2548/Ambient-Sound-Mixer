// Asking before something is removed (in a dialog that fits the app, not the browser's own box),
// and a short "Undo" bar after it's done.
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { Modal } from '../Modal';
import { useText } from './common';

export interface Ask {
  title: string;
  body: string;
  /** The button that goes ahead, e.g. "Delete playlist". */
  confirm: string;
  run: () => void;
}

interface Prompts {
  ask: (a: Ask) => void;
  /** Shows `message` with an Undo button for a few seconds. */
  undoable: (message: string, undo: () => void) => void;
}

const UNDO_FOR = 7000;

const Ctx = createContext<Prompts>({
  ask: (a) => window.confirm(a.body) && a.run(),
  undoable: () => {},
});
export const PromptsProvider = Ctx.Provider;
export const usePrompts = () => useContext(Ctx);

/** The dialog and the Undo bar, for the part of the app that hosts them. */
export function usePromptHost() {
  const x = useText();
  const [asking, setAsking] = useState<Ask | null>(null);
  const [undo, setUndo] = useState<{ message: string; undo: () => void; key: number } | null>(null);

  useEffect(() => {
    if (!undo) return;
    const t = window.setTimeout(() => setUndo(null), UNDO_FOR);
    return () => window.clearTimeout(t);
  }, [undo]);

  const close = useCallback(() => setAsking(null), []);
  const value = useMemo<Prompts>(
    () => ({ ask: setAsking, undoable: (message, fn) => setUndo({ message, undo: fn, key: Date.now() }) }),
    [],
  );

  const element = (
    <>
      {asking && (
        <Modal title={asking.title} onClose={close}>
          <div className="confirm-dialog">
            <p>{asking.body}</p>
            <div className="import-actions">
              <button type="button" className="btn-outline" onClick={close}>
                {x.cancel}
              </button>
              <button
                type="button"
                className="btn-primary btn-danger"
                autoFocus
                onClick={() => {
                  setAsking(null);
                  asking.run();
                }}
              >
                {asking.confirm}
              </button>
            </div>
          </div>
        </Modal>
      )}
      {undo && (
        <div className="undo-bar" role="status" key={undo.key}>
          <span>{undo.message}</span>
          <button
            type="button"
            className="undo-btn"
            onClick={() => {
              undo.undo();
              setUndo(null);
            }}
          >
            {x.undo}
          </button>
          <button type="button" className="icon-btn" aria-label={x.close} onClick={() => setUndo(null)}>
            <X size={14} />
          </button>
        </div>
      )}
    </>
  );
  return { value, element };
}
