// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useEffect, useRef, type RefObject } from 'react';

const controls = 'a[href], button, input, textarea, select, summary, iframe, [tabindex]';
const activePanels: HTMLElement[] = [];
let originalOverflow = '';

export function useOverlayFocus(open: boolean, panel: RefObject<HTMLElement | null>, options: {
  onDismiss?: () => void;
  initialFocus?: string | (() => HTMLElement | null | undefined);
  returnFocus?: RefObject<HTMLElement | null>;
  mobileOnly?: boolean;
} = {}) {
  const current = useRef(options);
  current.current = options;

  useEffect(() => {
    const root = panel.current;
    if (!open || !root) return;

    const trigger = current.current.returnFocus?.current ?? document.activeElement;
    if (!activePanels.length) {
      originalOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    activePanels.push(root);
    const focusables = () => [...root.querySelectorAll<HTMLElement>(controls)].filter(element =>
      element.tabIndex >= 0 && !element.matches(':disabled, input[type="hidden"]') && !element.closest('[hidden], [inert]') &&
      (element.checkVisibility?.({ visibilityProperty: true }) ?? getComputedStyle(element).visibility !== 'hidden'),
    );
    const frame = window.requestAnimationFrame(() => {
      if (activePanels.at(-1) !== root) return;
      const targets = focusables();
      const initial = current.current.initialFocus;
      const preferred = typeof initial === 'string' ? targets.find(target => target.matches(initial)) : initial?.();
      (preferred ?? targets[0] ?? root).focus({ preventScroll: true });
    });
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || activePanels.at(-1) !== root) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        current.current.onDismiss?.();
        return;
      }
      if (event.key !== 'Tab') return;
      const targets = focusables();
      const first = targets[0];
      const last = targets.at(-1);
      const focused = document.activeElement;
      if (!first || !root.contains(focused) || (event.shiftKey ? focused === first || focused === root : focused === last)) {
        event.preventDefault();
        (event.shiftKey ? last ?? root : first ?? root).focus();
      }
      event.stopPropagation();
    };
    const desktop = current.current.mobileOnly ? window.matchMedia('(min-width: 64rem)') : null;
    const onDesktop = (event: MediaQueryListEvent) => {
      if (event.matches) current.current.onDismiss?.();
    };
    document.addEventListener('keydown', onKey);
    desktop?.addEventListener('change', onDesktop);
    return () => {
      window.cancelAnimationFrame(frame);
      const wasTop = activePanels.at(-1) === root;
      activePanels.splice(activePanels.indexOf(root), 1);
      if (!activePanels.length) document.body.style.overflow = originalOverflow;
      document.removeEventListener('keydown', onKey);
      desktop?.removeEventListener('change', onDesktop);
      if (wasTop && trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, [open, panel]);
}
