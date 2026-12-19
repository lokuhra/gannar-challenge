import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TablePanel,
  TableRow,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Toaster,
} from '../src';

describe('Table', () => {
  it('renders pill rows inside a panel', () => {
    render(
      <TablePanel data-testid="panel">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Player</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell>Ana</TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </TablePanel>,
    );
    expect(screen.getByTestId('panel')).toHaveClass('gnr-table-panel');
    expect(screen.getByRole('table')).toHaveClass('gnr-table');
    expect(screen.getByRole('columnheader', { name: 'Player' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: 'Ana' })).toBeInTheDocument();
  });

  it('is a containing block, so a sr-only cell label cannot widen the page past the scroll box (T71)', () => {
    render(<TablePanel data-testid="panel" />);
    expect(screen.getByTestId('panel')).toHaveClass('relative', 'overflow-x-auto');
  });
});

describe('Tabs', () => {
  it('switches panels from the keyboard-reachable triggers', async () => {
    render(
      <Tabs defaultValue="a">
        <TabsList aria-label="Sections">
          <TabsTrigger value="a">Alpha</TabsTrigger>
          <TabsTrigger value="b">Beta</TabsTrigger>
        </TabsList>
        <TabsContent value="a">Panel A</TabsContent>
        <TabsContent value="b">Panel B</TabsContent>
      </Tabs>,
    );
    expect(screen.getByText('Panel A')).toBeVisible();
    await userEvent.click(screen.getByRole('tab', { name: 'Beta' }));
    expect(screen.getByText('Panel B')).toBeVisible();
  });
});

describe('Dialog', () => {
  it('opens with a title and description and a close control', async () => {
    render(
      <Dialog>
        <DialogTrigger>Open</DialogTrigger>
        <DialogContent closeLabel="Close">
          <DialogTitle>Rule change</DialogTitle>
          <DialogDescription>Confirm the change</DialogDescription>
        </DialogContent>
      </Dialog>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(screen.getByRole('dialog', { name: 'Rule change' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument();
  });
});

describe('Select and Toaster', () => {
  it('renders the select trigger with its placeholder', () => {
    render(
      <Select>
        <SelectTrigger aria-label="Player">
          <SelectValue placeholder="Pick a player" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="1">Ana</SelectItem>
        </SelectContent>
      </Select>,
    );
    expect(screen.getByRole('combobox', { name: 'Player' })).toHaveTextContent('Pick a player');
  });

  it('renders the toast region', () => {
    render(<Toaster />);
    expect(document.querySelector('section[aria-label]')).not.toBeNull();
  });
});
