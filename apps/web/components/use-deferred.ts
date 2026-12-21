import {
  useCallback,
  useEffect,
  useState,
  type KeyboardEvent,
  type ButtonHTMLAttributes,
  type MouseEvent,
  type PointerEvent,
} from 'react';

interface Deferred<M> {
  module: M | null;
  preload: () => void;
  summon: () => void;
}

/**
 * A module that loads when the user reaches for its control, not with the page (T182). `preload` (hover, focus)
 * only fetches it, so the closed control stays the same node; `summon` (press) renders it. `load` must be a
 * module-level function.
 */
export function useDeferred<M>(load: () => Promise<M>): Deferred<M> {
  const [module, setModule] = useState<M | null>(null);
  // A failed fetch leaves the closed control in place; the next reach asks again
  const preload = useCallback(() => {
    load().catch(() => undefined);
  }, [load]);
  const summon = useCallback(() => {
    load().then(setModule, () => undefined);
  }, [load]);
  return { module, preload, summon };
}

interface DeferredControl<M> {
  module: M | null;
  open: boolean;
  setOpen: (open: boolean) => void;
  /** Whether the press that opened it came from the keyboard. */
  byKeyboard: boolean;
  show: () => void;
  /** Everything the closed button needs while the module is not there. */
  closed: ButtonHTMLAttributes<HTMLButtonElement> & { 'data-state': 'closed' };
}

/**
 * A button that opens something which loads on demand: reaching for it fetches the module, pressing it (or one
 * of `openKeys`) opens it. Presses open on pointer down, like Radix's menus. `openKeys` are the keys that open
 * without a click of their own.
 */
export function useDeferredControl<M>(
  load: () => Promise<M>,
  openKeys: readonly string[] = [],
): DeferredControl<M> {
  const { module, preload, summon } = useDeferred(load);
  const [open, setOpen] = useState(false);
  const [byKeyboard, setByKeyboard] = useState(false);
  const press = (keyboard: boolean): void => {
    summon();
    setByKeyboard(keyboard);
    setOpen(true);
  };
  const closed = {
    type: 'button',
    'aria-expanded': false,
    'data-state': 'closed',
    onPointerEnter: preload,
    onFocus: preload,
    onPointerDown: (event: PointerEvent) => {
      if (event.button === 0) press(false);
    },
    onClick: (event: MouseEvent) => {
      press(event.detail === 0);
    },
    onKeyDown: (event: KeyboardEvent) => {
      if (!openKeys.includes(event.key)) return;
      event.preventDefault();
      press(true);
    },
  } as const;
  return {
    module,
    open,
    setOpen,
    byKeyboard,
    show: () => {
      press(false);
    },
    closed,
  };
}

/**
 * A Radix menu focuses its first item only when it saw a key being used, and a menu that arrives on a key press
 * did not exist to see it. This tells it, after its own listener is in place and before its content mounts.
 */
export function useOpenedByKeyboard(byKeyboard: boolean): void {
  useEffect(() => {
    if (byKeyboard) document.dispatchEvent(new globalThis.KeyboardEvent('keydown'));
  }, [byKeyboard]);
}
