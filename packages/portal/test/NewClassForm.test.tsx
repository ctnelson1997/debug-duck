import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Routes, Route } from 'react-router-dom';
import { portalApi } from '../src/api/portalClient';
import { renderWithProviders } from './renderWithProviders';
import { NewClassForm } from '../src/components/NewClassForm';

function renderForm() {
  return renderWithProviders(
    <Routes>
      <Route path="/" element={<NewClassForm />} />
      <Route
        path="/classes/:id"
        element={<div data-testid="navigated-to-class">on class page</div>}
      />
    </Routes>,
    { initialEntries: ['/'] },
  );
}

describe('NewClassForm', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('starts collapsed and expands into a form when the trigger is clicked', async () => {
    const user = userEvent.setup();
    renderForm();

    expect(screen.queryByLabelText(/Class name/i)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /\+ New class/i }));

    expect(screen.getByLabelText(/Class name/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Code prefix/i)).toBeInTheDocument();
  });

  it('submits trimmed name + prefix and navigates to the created class', async () => {
    const user = userEvent.setup();
    const create = vi.spyOn(portalApi, 'createClass').mockResolvedValue({
      class: { id: 42, name: 'Intro', code: 'CS101-AAAA', studentCount: 0, createdAt: '' } as never,
    });

    renderForm();
    await user.click(screen.getByRole('button', { name: /\+ New class/i }));
    await user.type(screen.getByLabelText(/Class name/i), '  Intro to Programming  ');
    await user.type(screen.getByLabelText(/Code prefix/i), '  CS101  ');
    await user.click(screen.getByRole('button', { name: /Create class/i }));

    await waitFor(() =>
      expect(create).toHaveBeenCalledWith({ name: 'Intro to Programming', codePrefix: 'CS101' }),
    );
    expect(await screen.findByTestId('navigated-to-class')).toBeInTheDocument();
  });

  it('passes codePrefix as undefined when the prefix field is blank', async () => {
    const user = userEvent.setup();
    const create = vi.spyOn(portalApi, 'createClass').mockResolvedValue({
      class: { id: 1, name: 'x', code: 'CLASS-AAAA', studentCount: 0, createdAt: '' } as never,
    });

    renderForm();
    await user.click(screen.getByRole('button', { name: /\+ New class/i }));
    await user.type(screen.getByLabelText(/Class name/i), 'No prefix class');
    await user.click(screen.getByRole('button', { name: /Create class/i }));

    await waitFor(() =>
      expect(create).toHaveBeenCalledWith({ name: 'No prefix class', codePrefix: undefined }),
    );
  });

  it('shows an inline error message when the create mutation fails', async () => {
    const user = userEvent.setup();
    vi.spyOn(portalApi, 'createClass').mockRejectedValue(new Error('boom'));

    renderForm();
    await user.click(screen.getByRole('button', { name: /\+ New class/i }));
    await user.type(screen.getByLabelText(/Class name/i), 'Doomed class');
    await user.click(screen.getByRole('button', { name: /Create class/i }));

    expect(await screen.findByText(/Could not create class/i)).toBeInTheDocument();
  });

  it('Cancel returns to the collapsed trigger and clears local state', async () => {
    const user = userEvent.setup();
    renderForm();

    await user.click(screen.getByRole('button', { name: /\+ New class/i }));
    await user.type(screen.getByLabelText(/Class name/i), 'temporary');
    await user.click(screen.getByRole('button', { name: /Cancel/i }));

    expect(screen.queryByLabelText(/Class name/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /\+ New class/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /\+ New class/i }));
    expect((screen.getByLabelText(/Class name/i) as HTMLInputElement).value).toBe('');
  });
});
