import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PortalApiError, portalApi } from '../src/api/portalClient';
import { renderWithProviders } from './renderWithProviders';
import { SignIn } from '../src/routes/SignIn';

describe('SignIn', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows the magic-link form when not signed in and submits the entered email', async () => {
    vi.spyOn(portalApi, 'me').mockRejectedValue(new PortalApiError(401, 'unauthenticated'));
    const request = vi.spyOn(portalApi, 'requestMagicLink').mockResolvedValue({ ok: true } as never);
    const user = userEvent.setup();

    renderWithProviders(<SignIn />);

    const input = await screen.findByLabelText(/Email/i);
    await user.type(input, '  teacher@school.edu  ');
    await user.click(screen.getByRole('button', { name: /Send magic link/i }));

    await waitFor(() => expect(request).toHaveBeenCalledWith({ email: 'teacher@school.edu' }));
    expect(await screen.findByText(/Check your inbox/i)).toBeInTheDocument();
    expect(screen.getByText(/teacher@school\.edu/)).toBeInTheDocument();
  });

  it('redirects away when the teacher is already signed in', async () => {
    vi.spyOn(portalApi, 'me').mockResolvedValue({
      teacher: { id: 1, email: 'teacher@school.edu' } as never,
    });

    renderWithProviders(<SignIn />, { routePath: '/sign-in', initialEntries: ['/sign-in'] });

    expect(await screen.findByTestId('redirect-target')).toBeInTheDocument();
  });

  it('surfaces an error message when the magic-link request fails', async () => {
    vi.spyOn(portalApi, 'me').mockRejectedValue(new PortalApiError(401, 'unauthenticated'));
    vi.spyOn(portalApi, 'requestMagicLink').mockRejectedValue(new PortalApiError(500, 'down'));
    const user = userEvent.setup();

    renderWithProviders(<SignIn />);

    await user.type(await screen.findByLabelText(/Email/i), 'teacher@school.edu');
    await user.click(screen.getByRole('button', { name: /Send magic link/i }));

    expect(await screen.findByText(/Something went wrong/i)).toBeInTheDocument();
  });
});
