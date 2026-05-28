import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CopyButton } from '../src/components/CopyButton';

function stubClipboard(writeText: (s: string) => Promise<void>) {
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText },
    configurable: true,
    writable: true,
  });
}

describe('CopyButton', () => {
  it('writes value to the clipboard and flips label to "Copied"', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    stubClipboard(writeText);

    render(<CopyButton value="CS101-A7K2" />);

    await user.click(screen.getByRole('button', { name: 'Copy' }));

    expect(writeText).toHaveBeenCalledWith('CS101-A7K2');
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument();
  });

  it('honors a custom label and keeps it when the clipboard write rejects', async () => {
    const user = userEvent.setup();
    stubClipboard(vi.fn().mockRejectedValue(new Error('not allowed')));

    render(<CopyButton value="hi" label="Copy code" />);

    const button = screen.getByRole('button', { name: 'Copy code' });
    await user.click(button);

    expect(button).toHaveTextContent('Copy code');
    expect(screen.queryByText('Copied')).not.toBeInTheDocument();
  });
});
