import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Header, MobileNav, Sidebar } from '../src';

const items = [
  { href: '/play', label: 'Play', current: true },
  { href: '/backoffice', label: 'Back office', current: false },
];

describe('Header', () => {
  it('shows the demo banner next to the brand (D009)', () => {
    render(<Header brand="GANNAR" banner="Technical challenge demo - simulated balances" />);
    expect(screen.getByRole('banner')).toHaveClass('gnr-header');
    expect(screen.getByRole('note')).toHaveTextContent(
      'Technical challenge demo - simulated balances',
    );
  });
});

describe('Sidebar and MobileNav', () => {
  it('marks the current page in the sidebar', () => {
    render(<Sidebar label="Main" items={items} />);
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(nav).toHaveClass('gnr-sidebar');
    expect(screen.getByRole('link', { name: 'Play' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Back office' })).not.toHaveAttribute('aria-current');
  });

  it('renders the mobile bottom bar with the same items', () => {
    render(<MobileNav label="Mobile" items={items} />);
    const nav = screen.getByRole('navigation', { name: 'Mobile' });
    expect(nav).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Play' })).toHaveAttribute('aria-current', 'page');
  });
});
