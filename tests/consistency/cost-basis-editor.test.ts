// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import CostBasisEditor from '@/app/components/settings/CostBasisEditor';

const local = vi.hoisted(() => vi.fn());
vi.mock('@/lib/ledger/db', () => ({ listTransactions: local }));
vi.mock('next-intl', () => ({ useLocale: () => 'en', useTranslations: () => (key: string) => key }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

const props = {
  portfolios: [{ id: 'p', name: 'Growth' }, { id: 'q', name: 'Cash' }],
  portfolioId: 'p', onSelect: vi.fn(), onApply: vi.fn().mockResolvedValue(undefined), saving: false,
};

it('keeps the draft local and requires explicit confirmation', async () => {
  const request = vi.fn().mockResolvedValue(Response.json({ id: 'p', method: 'FIFO', rows: [] }));
  vi.stubGlobal('fetch', request);
  const ui = render(React.createElement(CostBasisEditor, { ...props, localMethod: null }));
  const apply = await ui.findByText('apply');
  expect(apply.hasAttribute('disabled')).toBe(true);
  fireEvent.click(ui.getByRole('button', { name: /AVCO/ }));
  expect(props.onApply).not.toHaveBeenCalled();
  expect(apply.hasAttribute('disabled')).toBe(false);
  expect(request).toHaveBeenCalledTimes(1);
  fireEvent.click(apply);
  expect(props.onApply).toHaveBeenCalledWith('AVCO', 'FIFO');
});

it('discards the previous preview when the chosen portfolio changes', async () => {
  const request = vi.fn().mockResolvedValueOnce(Response.json({ id: 'p', method: 'FIFO', rows: [] }))
    .mockResolvedValueOnce(Response.json({ id: 'q', method: 'AVCO', rows: [] }));
  vi.stubGlobal('fetch', request);
  const view = (id: string) => React.createElement(CostBasisEditor, { ...props, key: id, portfolioId: id, localMethod: null });
  const ui = render(view('p'));
  await ui.findByText('apply');
  fireEvent.change(ui.getByRole('combobox'), { target: { value: 'q' } });
  expect(props.onSelect).toHaveBeenCalledWith('q');
  ui.rerender(view('q'));
  await ui.findByText('apply');
  expect(ui.getByRole('button', { name: /AVCO/ }).getAttribute('aria-pressed')).toBe('true');
  expect(request.mock.calls[1][0]).toBe('/api/portfolio/cost-basis?id=q');
  expect(props.onApply).not.toHaveBeenCalled();
});

it('reads the guest ledger locally, never calling the account API', async () => {
  const request = vi.fn();
  vi.stubGlobal('fetch', request);
  local.mockResolvedValueOnce([]);
  const ui = render(React.createElement(CostBasisEditor, { ...props, localMethod: 'AVCO' }));
  await ui.findByText('apply');
  expect(local).toHaveBeenCalledWith('guest', 'local-portfolio');
  expect(ui.queryByRole('combobox')).toBeNull();
  fireEvent.click(ui.getByRole('button', { name: /FIFO/ }));
  fireEvent.click(ui.getByText('apply'));
  expect(props.onApply).toHaveBeenCalledWith('FIFO', 'AVCO');
  expect(request).not.toHaveBeenCalled();
});
