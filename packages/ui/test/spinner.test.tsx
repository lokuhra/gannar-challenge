// T48: the circular brand-blue loading spinner of the GANNAR reference (owner-03).
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Spinner } from '../src';

describe('Spinner', () => {
  it('is a status with an accessible name and a spinning brand-blue ring', () => {
    render(<Spinner label="Loading" />);
    const status = screen.getByRole('status', { name: 'Loading' });
    const ring = status.querySelector('svg');
    expect(ring).toHaveClass('animate-spin', 'text-primary');
    expect(ring).toHaveAttribute('aria-hidden', 'true');
  });

  it('takes a size class', () => {
    render(<Spinner label="Loading" className="size-6" />);
    expect(screen.getByRole('status')).toHaveClass('size-6');
  });
});
