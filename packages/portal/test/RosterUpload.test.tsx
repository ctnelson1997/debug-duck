import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { portalApi } from '../src/api/portalClient';
import { renderWithProviders } from './renderWithProviders';
import { RosterUpload } from '../src/components/RosterUpload';

function csvFile(content = 'name\nAda Lovelace\n', name = 'roster.csv'): File {
  return new File([content], name, { type: 'text/csv' });
}

describe('RosterUpload', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders the explainer text + a file picker that accepts CSV', () => {
    const { container } = renderWithProviders(<RosterUpload classId={7} />);

    expect(screen.getByText(/Upload a roster/i)).toBeInTheDocument();
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input).not.toBeNull();
    expect(input.accept).toMatch(/csv/);
  });

  it('uploads the chosen file via portalApi.uploadRoster and shows the result summary', async () => {
    const upload = vi.spyOn(portalApi, 'uploadRoster').mockResolvedValue({
      added: 3,
      matched: 1,
      skipped: 0,
      errors: [],
    });
    const user = userEvent.setup();

    const { container } = renderWithProviders(<RosterUpload classId={7} />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(input, csvFile());

    await waitFor(() => expect(upload).toHaveBeenCalledTimes(1));
    const [calledClassId, calledFile] = upload.mock.calls[0];
    expect(calledClassId).toBe(7);
    expect(calledFile).toBeInstanceOf(File);

    expect(await screen.findByText(/3 added/i)).toBeInTheDocument();
    expect(screen.getByText(/1 already present/i)).toBeInTheDocument();
    expect(screen.queryByText(/skipped due to errors/i)).not.toBeInTheDocument();
  });

  it('renders row-level errors inside a collapsible details element', async () => {
    vi.spyOn(portalApi, 'uploadRoster').mockResolvedValue({
      added: 1,
      matched: 0,
      skipped: 2,
      errors: [
        { row: 3, message: 'duplicate email' },
        { row: 0, message: 'missing name column' },
      ],
    });
    const user = userEvent.setup();

    const { container } = renderWithProviders(<RosterUpload classId={9} />);
    await user.upload(container.querySelector('input[type="file"]') as HTMLInputElement, csvFile());

    expect(await screen.findByText(/2 skipped due to errors/i)).toBeInTheDocument();
    expect(screen.getByText(/row 3: duplicate email/i)).toBeInTheDocument();
    expect(screen.getByText(/missing name column/i)).toBeInTheDocument();
  });

  it('shows an error message when the upload mutation rejects', async () => {
    vi.spyOn(portalApi, 'uploadRoster').mockRejectedValue(new Error('413 too large'));
    const user = userEvent.setup();

    const { container } = renderWithProviders(<RosterUpload classId={2} />);
    await user.upload(container.querySelector('input[type="file"]') as HTMLInputElement, csvFile());

    expect(await screen.findByText(/Upload failed: 413 too large/i)).toBeInTheDocument();
  });
});
