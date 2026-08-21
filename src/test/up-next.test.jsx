import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, screen } from '@testing-library/react';
import VideoPlayer from '../components/VideoPlayer';

/**
 * Regression tests for the Up Next auto-advance countdown.
 *
 * Bug being guarded against: the reset effect used to key on the `upNext`
 * *object*, which parents rebuild inline on every render. A re-render in the
 * middle of the countdown (e.g. the saveProgress context update fired inside
 * `onEnded`) tore the interval down before its first tick — the overlay
 * flashed and auto-advance never happened.
 */

function renderPlayer(props = {}) {
  return render(<VideoPlayer src="/video.mp4" title="test" {...props} />);
}

// Fire `ended` on the underlying <video> element.
function fireEnded(container) {
  const video = container.querySelector('video');
  act(() => {
    video.dispatchEvent(new Event('ended'));
  });
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('VideoPlayer up-next countdown', () => {
  it('survives parent re-renders that pass a fresh upNext object with the same label', () => {
    const onSelect = vi.fn();
    const { rerender, container } = renderPlayer({
      upNext: { label: 'S1 E2 · Next', onSelect },
    });

    fireEnded(container);
    expect(screen.getByText(/Up Next in/i)).toBeTruthy();

    // Parent re-renders (new object identity, same target) mid-countdown.
    for (let i = 0; i < 3; i += 1) {
      rerender(
        <VideoPlayer src="/video.mp4" title="test" upNext={{ label: 'S1 E2 · Next', onSelect }} />
      );
    }

    // The full 10s countdown still completes and fires exactly once.
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/Up Next in/i)).toBeNull();
  });

  it('does not double-fire when the user clicks "Play now"', () => {
    const onSelect = vi.fn();
    const { container } = renderPlayer({
      upNext: { label: 'S1 E2 · Next', onSelect },
    });

    fireEnded(container);
    act(() => {
      vi.advanceTimersByTime(2_000);
    });

    const playNow = screen.getByRole('button', { name: /play now/i });
    act(() => {
      playNow.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(onSelect).toHaveBeenCalledTimes(1);

    // The cancelled interval must not fire onSelect again later.
    act(() => {
      vi.advanceTimersByTime(15_000);
    });
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('cancel stops the countdown without selecting', () => {
    const onSelect = vi.fn();
    const { container } = renderPlayer({
      upNext: { label: 'S1 E2 · Next', onSelect },
    });

    fireEnded(container);
    const cancel = screen.getByRole('button', { name: /cancel/i });
    act(() => {
      cancel.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(screen.queryByText(/Up Next in/i)).toBeNull();

    act(() => {
      vi.advanceTimersByTime(15_000);
    });
    expect(onSelect).not.toHaveBeenCalled();
  });
});
