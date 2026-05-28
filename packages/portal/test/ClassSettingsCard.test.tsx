import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PortalClassSettingsResponse } from '@debug-duck/contract';
import { portalApi } from '../src/api/portalClient';
import { renderWithProviders } from './renderWithProviders';
import { ClassSettingsCard } from '../src/components/ClassSettingsCard';

function settingsResponse(
  overrides: Partial<PortalClassSettingsResponse['settings']> = {},
): PortalClassSettingsResponse {
  return {
    settings: {
      classId: 5,
      model: 'claude-sonnet-4-6',
      systemPromptAddendum: '',
      rateLimitPerPeriod: 20,
      periodSeconds: 3600,
      ...overrides,
    },
    allowedModels: [
      { id: 'claude-haiku-4-5', label: 'Haiku 4.5', hint: 'Fastest' },
      { id: 'claude-sonnet-4-6', label: 'Sonnet 4.6', hint: 'Balanced' },
      { id: 'claude-opus-4-7', label: 'Opus 4.7', hint: 'Most capable' },
    ],
  };
}

describe('ClassSettingsCard', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows a loading state while settings are fetched', () => {
    vi.spyOn(portalApi, 'getSettings').mockReturnValue(new Promise(() => {}) as never);
    renderWithProviders(<ClassSettingsCard classId={5} />);
    expect(screen.getByText(/Loading…/i)).toBeInTheDocument();
  });

  it('renders an error state when settings fail to load', async () => {
    vi.spyOn(portalApi, 'getSettings').mockRejectedValue(new Error('500'));
    renderWithProviders(<ClassSettingsCard classId={5} />);
    expect(await screen.findByText(/Couldn't load settings/i)).toBeInTheDocument();
  });

  it('hydrates the form from loaded settings and keeps Save disabled until something changes', async () => {
    vi.spyOn(portalApi, 'getSettings').mockResolvedValue(settingsResponse());
    renderWithProviders(<ClassSettingsCard classId={5} />);

    await screen.findByRole('button', { name: /Save settings/i });
    const selects = screen.getAllByRole('combobox') as HTMLSelectElement[];
    const modelSelect = selects.find((s) =>
      Array.from(s.options).some((o) => o.value === 'claude-opus-4-7'),
    )!;
    expect(modelSelect.value).toBe('claude-sonnet-4-6');
    expect(screen.getByRole('button', { name: /Save settings/i })).toBeDisabled();
  });

  it('PATCHes only the dirty model selection and shows the saved confirmation', async () => {
    vi.spyOn(portalApi, 'getSettings').mockResolvedValue(settingsResponse());
    const update = vi.spyOn(portalApi, 'updateSettings').mockResolvedValue(
      settingsResponse({ model: 'claude-opus-4-7' }),
    );
    const user = userEvent.setup();

    renderWithProviders(<ClassSettingsCard classId={5} />);

    await screen.findByRole('button', { name: /Save settings/i });
    const selects = screen.getAllByRole('combobox') as HTMLSelectElement[];
    const modelSelect = selects.find((s) =>
      Array.from(s.options).some((o) => o.value === 'claude-opus-4-7'),
    )!;
    await user.selectOptions(modelSelect, 'claude-opus-4-7');

    const save = screen.getByRole('button', { name: /Save settings/i });
    expect(save).not.toBeDisabled();
    await user.click(save);

    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update.mock.calls[0][0]).toBe(5);
    expect(update.mock.calls[0][1]).toMatchObject({
      model: 'claude-opus-4-7',
      rateLimitPerPeriod: 20,
      periodSeconds: 3600,
    });
    expect(await screen.findByText(/Saved\./i)).toBeInTheDocument();
  });

  it('sends rateLimitPerPeriod: null when the rate limit checkbox is unchecked', async () => {
    vi.spyOn(portalApi, 'getSettings').mockResolvedValue(settingsResponse());
    const update = vi.spyOn(portalApi, 'updateSettings').mockResolvedValue(
      settingsResponse({ rateLimitPerPeriod: null }),
    );
    const user = userEvent.setup();

    renderWithProviders(<ClassSettingsCard classId={5} />);

    const checkbox = (await screen.findByLabelText(/Per-student rate limit/i)) as HTMLInputElement;
    expect(checkbox.checked).toBe(true);
    await user.click(checkbox);
    expect(checkbox.checked).toBe(false);

    await user.click(screen.getByRole('button', { name: /Save settings/i }));

    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update.mock.calls[0][1]).toMatchObject({ rateLimitPerPeriod: null });
  });
});
