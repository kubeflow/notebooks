import React, { useState } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import { emptyImage } from '~/app/pages/WorkspaceKinds/Form/helpers';
import { WorkspaceKindFormImage } from '~/app/pages/WorkspaceKinds/Form/image/WorkspaceKindFormImage';
import { WorkspaceKindImageConfigData } from '~/app/types';

jest.mock('mod-arch-kubeflow', () => ({
  useThemeContext: () => ({ isMUITheme: false }),
}));

const ImageFormHarness: React.FC<{ imageCount: number }> = ({ imageCount }) => {
  const [imageConfig, setImageConfig] = useState<WorkspaceKindImageConfigData>({
    default: 'image-1',
    values: Array.from({ length: imageCount }, (_, i) => ({
      ...emptyImage,
      id: `image-${i + 1}`,
      displayName: `Image ${i + 1}`,
    })),
  });

  return (
    <WorkspaceKindFormImage
      mode="edit"
      imageConfig={imageConfig}
      updateImageConfig={setImageConfig}
    />
  );
};

const removeFirstVisibleRow = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(screen.getByTestId('images-table-row-0-kebab'));
  await user.click(await screen.findByRole('menuitem', { name: 'Remove' }));
  await user.click(screen.getByTestId('remove-image-confirm-button'));
};

describe('WorkspaceKindFormPaginatedTable', () => {
  it('shows the previous page after removing the only row on the last page', async () => {
    const user = userEvent.setup();
    render(<ImageFormHarness imageCount={11} />);

    await user.click(screen.getByRole('button', { name: 'Workspace Images' }));
    await user.click(screen.getByRole('button', { name: 'Go to next page' }));
    const table = screen.getByTestId('images-table');
    expect(within(table).getByText('image-11')).toBeInTheDocument();
    expect(within(table).queryByText('image-10')).not.toBeInTheDocument();

    await removeFirstVisibleRow(user);

    expect(within(table).queryByText('image-11')).not.toBeInTheDocument();
    expect(within(table).getByText('image-1')).toBeInTheDocument();
    expect(within(table).getByText('image-10')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Go to previous page' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Go to next page' })).toBeDisabled();
  });

  it('stays on the last page when it still has rows after a removal', async () => {
    const user = userEvent.setup();
    render(<ImageFormHarness imageCount={12} />);

    await user.click(screen.getByRole('button', { name: 'Workspace Images' }));
    await user.click(screen.getByRole('button', { name: 'Go to next page' }));
    await removeFirstVisibleRow(user);

    const table = screen.getByTestId('images-table');
    expect(within(table).queryByText('image-11')).not.toBeInTheDocument();
    expect(within(table).getByText('image-12')).toBeInTheDocument();
    expect(within(table).queryByText('image-10')).not.toBeInTheDocument();
  });
});
