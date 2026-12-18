// Risk levels never rely on color alone (conventions/07): text label + icon + color token.
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { RiskLevelBadge } from '../src';

const LEVELS = ['LOW', 'MEDIUM', 'HIGH', 'BLOCKED'] as const;

describe('RiskLevelBadge', () => {
  it.each(LEVELS)('shows the %s label next to a hidden decorative icon', (level) => {
    const { container } = render(<RiskLevelBadge level={level} label={`label-${level}`} />);
    expect(screen.getByText(`label-${level}`)).toBeInTheDocument();
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(container.firstElementChild).toHaveAttribute('data-level', level);
  });

  it('uses a different color class and icon for every level', () => {
    const classes = new Set<string>();
    const icons = new Set<string>();
    for (const level of LEVELS) {
      const { container, unmount } = render(<RiskLevelBadge level={level} label={level} />);
      classes.add(container.firstElementChild?.className ?? '');
      icons.add(container.querySelector('svg')?.getAttribute('class') ?? '');
      unmount();
    }
    expect(classes.size).toBe(4);
    expect(icons.size).toBe(4);
  });
});
