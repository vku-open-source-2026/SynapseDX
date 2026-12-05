// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
// @vitest-environment jsdom
import * as React from 'react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Button } from '../src/components/ui';
import { Modal } from '../src/components/Modal';
import { Toaster } from '../src/components/Toaster';
import { useToastStore } from '../src/stores/toastStore';
import { ApiError, formatApiError } from '../src/lib/httpClient';

afterEach(() => {
  cleanup();
  useToastStore.setState({ items: [] });
});

describe('UX review fixes regressions', () => {
  it('Button defaults to type="button" inside a form unless type="submit" is passed', () => {
    const onSubmit = vi.fn((event: React.FormEvent) => event.preventDefault());
    render(
      <form onSubmit={onSubmit}>
        <Button>Cancel</Button>
        <Button type="submit">Save</Button>
      </form>,
    );

    const cancel = screen.getByRole('button', { name: 'Cancel' });
    const save = screen.getByRole('button', { name: 'Save' });
    expect(cancel.getAttribute('type')).toBe('button');
    expect(save.getAttribute('type')).toBe('submit');

    fireEvent.click(cancel);
    expect(onSubmit).not.toHaveBeenCalled();

    fireEvent.click(save);
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('Modal keeps input focus across parent re-renders with inline onClose and respects dismissible={false}', async () => {
    const onClose = vi.fn();
    function Harness() {
      const [first, setFirst] = useState('');
      const [second, setSecond] = useState('');
      return (
        <Modal
          open
          dismissible={false}
          title="Critical confirmation"
          onClose={() => onClose()}
        >
          <input
            aria-label="First field"
            value={first}
            onChange={(event) => setFirst(event.target.value)}
          />
          <input
            aria-label="Second field"
            value={second}
            onChange={(event) => setSecond(event.target.value)}
          />
        </Modal>
      );
    }

    render(<Harness />);
    const firstInput = screen.getByLabelText('First field') as HTMLInputElement;
    const secondInput = screen.getByLabelText('Second field') as HTMLInputElement;
    await waitFor(() => {
      expect(document.activeElement).toBe(firstInput);
    });

    secondInput.focus();
    expect(document.activeElement).toBe(secondInput);

    fireEvent.change(secondInput, { target: { value: 'typed value' } });
    expect(secondInput.value).toBe('typed value');
    expect(document.activeElement).toBe(secondInput);

    const dialog = screen.getByRole('dialog');
    const backdrop = dialog.previousElementSibling as HTMLElement;
    fireEvent.click(backdrop);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('Toaster keeps aria-live="polite" mounted when empty and uses role="alert" for bad toasts', () => {
    render(<Toaster />);
    const liveRegion = document.querySelector('[aria-live="polite"]');
    expect(liveRegion).not.toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();

    act(() => {
      useToastStore.getState().push('Connection dropped.', 'bad');
    });
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('Connection dropped.');
  });

  it('formatApiError appends Request ID when ApiError carries requestId', () => {
    const errWithId = new ApiError(502, 'bad_gateway', 'Upstream timed out', undefined, 'req-42xyz');
    expect(formatApiError(errWithId)).toBe('Upstream timed out (Request ID: req-42xyz)');

    const generic = new Error('Plain failure');
    expect(formatApiError(generic)).toBe('Plain failure');
    expect(formatApiError('unknown', 'Fallback text')).toBe('Fallback text');
  });
});
