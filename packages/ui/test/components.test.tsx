// Spec 004 CA-10 (components render): every component renders and exposes its accessible contract.
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Badge, Button, Card, CardBody, Input, LiveDot, Pill } from '../src';

describe('Button', () => {
  it.each(['primary', 'secondary', 'success', 'outline', 'ghost'] as const)(
    'renders the %s variant with the hover rim class',
    (variant) => {
      render(<Button variant={variant}>Go</Button>);
      const button = screen.getByRole('button', { name: 'Go' });
      expect(button).toHaveClass('gnr-btn', `gnr-btn-${variant}`);
    },
  );

  it('defaults to primary, supports the large size and fires clicks', async () => {
    const onClick = vi.fn();
    render(
      <Button size="lg" onClick={onClick}>
        Place bet
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Place bet' });
    expect(button).toHaveClass('gnr-btn-primary', 'gnr-btn-lg');
    await userEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('does not fire when disabled', async () => {
    const onClick = vi.fn();
    render(
      <Button disabled onClick={onClick}>
        Off
      </Button>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Off' }));
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe('Card, Badge, Pill, Input, LiveDot', () => {
  it('renders a card with a body', () => {
    render(
      <Card data-testid="card">
        <CardBody>Body</CardBody>
      </Card>,
    );
    expect(screen.getByTestId('card')).toHaveClass('gnr-card');
    expect(screen.getByText('Body')).toHaveClass('gnr-card-body');
  });

  it('renders a badge and a pill', () => {
    render(
      <>
        <Badge>New</Badge>
        <Pill>Player 7</Pill>
      </>,
    );
    expect(screen.getByText('New')).toHaveClass('gnr-badge');
    expect(screen.getByText('Player 7')).toHaveClass('gnr-pill');
  });

  it('renders a labelled input that can be marked invalid', () => {
    render(<Input aria-label="Stake" aria-invalid="true" placeholder="0.00" />);
    const input = screen.getByRole('textbox', { name: 'Stake' });
    expect(input).toHaveClass('gnr-input');
    expect(input).toBeInvalid();
  });

  it('renders the live dot with an accessible label', () => {
    render(<LiveDot label="Live" />);
    expect(screen.getByRole('status', { name: 'Live' })).toBeInTheDocument();
  });
});
