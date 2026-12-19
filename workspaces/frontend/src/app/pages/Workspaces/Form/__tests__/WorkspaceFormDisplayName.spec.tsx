import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import { WorkspaceForm } from '~/app/pages/Workspaces/Form/WorkspaceForm';
import { useWorkspaceFormLocationData } from '~/app/hooks/useWorkspaceFormLocationData';
import useWorkspaceKinds from '~/app/hooks/useWorkspaceKinds';
import useWorkspaceFormData, { EMPTY_FORM_DATA } from '~/app/hooks/useWorkspaceFormData';
import usePodTemplateOptionsListValues from '~/app/hooks/usePodTemplateOptionsListValues';
import { buildMockWorkspaceKind } from '~/shared/mock/mockBuilder';
import { WorkspacekindsWorkspaceKindListItem } from '~/generated/data-contracts';

jest.mock('mod-arch-core', () => ({
  ...jest.requireActual('mod-arch-core'),
  useNotification: () => ({ success: jest.fn(), error: jest.fn() }),
}));
jest.mock('~/app/routerHelper', () => ({ useTypedNavigate: () => jest.fn() }));
jest.mock('~/app/hooks/useNotebookAPI', () => ({
  useNotebookAPI: () => ({ api: {}, apiAvailable: true }),
}));
jest.mock('~/app/hooks/useWorkspaceFormLocationData');
jest.mock('~/app/hooks/useWorkspaceKinds');
jest.mock('~/app/hooks/useWorkspaceFormData', () => ({
  ...jest.requireActual('~/app/hooks/useWorkspaceFormData'),
  __esModule: true,
  default: jest.fn(),
}));
jest.mock('~/app/hooks/usePodTemplateOptionsListValues');

jest.mock('~/app/pages/Workspaces/Form/kind/WorkspaceFormKindSelection', () => ({
  WorkspaceFormKindSelection: ({
    workspaceKinds,
    onSelect,
  }: {
    workspaceKinds: WorkspacekindsWorkspaceKindListItem[];
    onSelect: (kind: WorkspacekindsWorkspaceKindListItem) => void;
  }) => (
    <button type="button" data-testid="select-kind" onClick={() => onSelect(workspaceKinds[0])}>
      Select kind
    </button>
  ),
}));
jest.mock('~/app/pages/Workspaces/Form/image/WorkspaceFormImageSelection', () => ({
  WorkspaceFormImageSelection: () => null,
}));
jest.mock('~/app/pages/Workspaces/Form/podConfig/WorkspaceFormPodConfigSelection', () => ({
  WorkspaceFormPodConfigSelection: () => null,
}));
jest.mock('~/app/pages/Workspaces/Form/properties/WorkspaceFormPropertiesVolumes', () => ({
  WorkspaceFormPropertiesVolumes: () => null,
}));
jest.mock('~/app/pages/Workspaces/Form/properties/WorkspaceFormPropertiesSecrets', () => ({
  WorkspaceFormPropertiesSecrets: () => null,
}));
jest.mock('~/app/pages/Workspaces/Form/WorkspaceFormSummaryPanel', () => ({
  WorkspaceFormSummaryPanel: () => null,
}));

describe('WorkspaceForm display name', () => {
  const kind = buildMockWorkspaceKind({ name: 'jupyterlab' });
  const option = { displayName: 'Option', hidden: false, restrictions: { deny: false } };

  beforeEach(() => {
    jest.clearAllMocks();
    jest
      .mocked(useWorkspaceFormLocationData)
      .mockReturnValue({ mode: 'create', namespace: 'team-a' });
    jest.mocked(useWorkspaceKinds).mockReturnValue([[kind], true, undefined, jest.fn()]);
    jest
      .mocked(useWorkspaceFormData)
      .mockReturnValue([EMPTY_FORM_DATA, true, undefined, jest.fn()]);
    jest.mocked(usePodTemplateOptionsListValues).mockReturnValue([
      {
        imageConfig: { default: 'image-1', values: [{ ...option, id: 'image-1' }] },
        podConfig: { default: 'pod-1', values: [{ ...option, id: 'pod-1' }] },
      },
      true,
      undefined,
    ] as never);
  });

  const typeDisplayName = async (displayName: string) => {
    const user = userEvent.setup();
    render(<WorkspaceForm />);
    await user.click(screen.getByTestId('select-kind'));
    for (let step = 0; step < 3; step += 1) {
      await user.click(screen.getByTestId('next-button'));
    }
    await user.type(screen.getByTestId('workspace-display-name'), displayName);
    return {
      resourceName: screen.getByTestId('workspace-resource-name-value').textContent,
      blur: () => user.click(document.body),
    };
  };

  it('keeps the generated resource name when the display name loses focus', async () => {
    const { resourceName, blur } = await typeDisplayName('My Workspace');
    expect(resourceName).toMatch(/^my-workspace-[a-z0-9]{4}$/);

    await blur();

    expect(screen.getByTestId('workspace-display-name')).toHaveValue('My Workspace');
    expect(screen.getByTestId('workspace-resource-name-value')).toHaveTextContent(resourceName!);
  });

  it('trims surrounding whitespace on blur without regenerating the resource name', async () => {
    const { resourceName, blur } = await typeDisplayName('  My Workspace  ');

    await blur();

    expect(screen.getByTestId('workspace-display-name')).toHaveValue('My Workspace');
    expect(screen.getByTestId('workspace-resource-name-value')).toHaveTextContent(resourceName!);
  });
});
