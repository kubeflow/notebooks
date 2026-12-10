import React, { useState } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import { WorkspaceKindFormImagePort } from '~/app/pages/WorkspaceKinds/Form/image/WorkspaceKindFormImagePort';
import { WorkspaceKindFormImageModal } from '~/app/pages/WorkspaceKinds/Form/image/WorkspaceKindFormImageModal';
import {
  ImagePullPolicy,
  WorkspaceKindImageConfigValue,
  WorkspaceKindImagePort,
} from '~/app/types';
import { V1Beta1WorkspaceKindPort, V1Beta1ImagePortProtocol } from '~/generated/data-contracts';

jest.mock('mod-arch-kubeflow', () => ({
  useThemeContext: () => ({ isMUITheme: false }),
}));

const makePort = (overrides: Partial<WorkspaceKindImagePort> = {}): WorkspaceKindImagePort => ({
  id: 'http',
  displayName: 'HTTP',
  port: 8888,
  protocol: 'HTTP',
  ...overrides,
});

const declaredPorts: V1Beta1WorkspaceKindPort[] = ['http', 'jupyter', 'tf'].map((id) => ({
  id,
  defaultDisplayName: id,
  protocol: V1Beta1ImagePortProtocol.ImagePortProtocolHTTP,
}));

const threePorts = (): WorkspaceKindImagePort[] => [
  makePort({ id: 'http', displayName: 'HTTP', port: 8888 }),
  makePort({ id: 'jupyter', displayName: 'JupyterLab', port: 8889 }),
  makePort({ id: 'tf', displayName: 'TensorBoard', port: 6006 }),
];

// Owns `ports` like the image modal does, so edits update the same mounted editor.
const StatefulEditor: React.FC<{
  initial: WorkspaceKindImagePort[];
  declared?: V1Beta1WorkspaceKindPort[];
  onChange?: (ports: WorkspaceKindImagePort[]) => void;
}> = ({ initial, declared = declaredPorts, onChange }) => {
  const [ports, setPorts] = useState(initial);
  return (
    <WorkspaceKindFormImagePort
      ports={ports}
      setPorts={(next) => {
        setPorts(next);
        onChange?.(next);
      }}
      declaredPorts={declared}
    />
  );
};

const optionValues = (testId: string) =>
  within(screen.getByTestId(testId))
    .getAllByRole('option')
    .map((o) => (o as HTMLOptionElement).value);

describe('WorkspaceKindFormImagePort', () => {
  it('renders every existing port and enables Remove only with more than one row', () => {
    const { unmount } = render(<StatefulEditor initial={threePorts()} />);
    expect(screen.getAllByTestId(/^port-row-\d+$/)).toHaveLength(3);
    expect(screen.getByTestId('port-id-select-1')).toHaveValue('jupyter');
    expect(screen.getByTestId('port-display-name-input-1')).toHaveValue('JupyterLab');
    expect(screen.getByTestId('port-number-input-2')).toHaveValue(6006);
    expect(screen.getByTestId('port-remove-0')).toBeEnabled();
    unmount();

    render(<StatefulEditor initial={[makePort()]} />);
    expect(screen.getByTestId('port-remove-0')).toBeDisabled();
  });

  it('hides the table but keeps Add Port when there are no ports', () => {
    render(<StatefulEditor initial={[]} />);
    expect(screen.queryByTestId('ports-table')).not.toBeInTheDocument();
    expect(screen.getByTestId('add-port-button')).toBeInTheDocument();
  });

  it('adds a blank row whose errors stay hidden until the row is edited', async () => {
    const user = userEvent.setup();
    const onChange = jest.fn();
    render(<StatefulEditor initial={[makePort()]} onChange={onChange} />);

    await user.click(screen.getByTestId('add-port-button'));
    expect(onChange).toHaveBeenLastCalledWith([
      makePort(),
      { id: '', displayName: '', port: 0, protocol: 'HTTP' },
    ]);
    expect(screen.getByTestId('port-id-select-1')).toHaveValue('');
    expect(screen.getByTestId('port-number-input-1')).toHaveValue(null);
    expect(screen.queryByText('Port ID is required')).not.toBeInTheDocument();

    await user.type(screen.getByTestId('port-display-name-input-1'), 'X');
    expect(screen.getByText('Port ID is required')).toBeInTheDocument();
    expect(screen.getByText('Display name must be at least 2 characters')).toBeInTheDocument();
  });

  it('edits ID, display name and port number in place', async () => {
    const user = userEvent.setup();
    const onChange = jest.fn();
    render(<StatefulEditor initial={[makePort()]} onChange={onChange} />);

    await user.selectOptions(screen.getByTestId('port-id-select-0'), 'jupyter');
    await user.clear(screen.getByTestId('port-display-name-input-0'));
    await user.type(screen.getByTestId('port-display-name-input-0'), 'Main');
    await user.clear(screen.getByTestId('port-number-input-0'));
    await user.type(screen.getByTestId('port-number-input-0'), '9000');

    expect(onChange).toHaveBeenLastCalledWith([
      makePort({ id: 'jupyter', displayName: 'Main', port: 9000 }),
    ]);
  });

  it('removes a middle row while the following row keeps its in-progress edit', async () => {
    const user = userEvent.setup();
    const onChange = jest.fn();
    render(<StatefulEditor initial={threePorts()} onChange={onChange} />);

    // Row 2 is mid-edit: its port field is blank (numeric value 0, shown as an error).
    await user.clear(screen.getByTestId('port-number-input-2'));
    await user.click(screen.getByTestId('port-remove-1'));

    expect(screen.getAllByTestId(/^port-row-\d+$/)).toHaveLength(2);
    expect(screen.getByTestId('port-id-select-0')).toHaveValue('http');
    expect(screen.getByTestId('port-number-input-0')).toHaveValue(8888);
    expect(screen.getByTestId('port-id-select-1')).toHaveValue('tf');
    expect(screen.getByTestId('port-number-input-1')).toHaveValue(null);
    expect(screen.getByTestId('port-number-input-1')).toHaveAccessibleDescription(
      expect.stringContaining('Port must be between 1 and 65535'),
    );
    expect(onChange).toHaveBeenLastCalledWith([
      makePort({ id: 'http', displayName: 'HTTP', port: 8888 }),
      makePort({ id: 'tf', displayName: 'TensorBoard', port: 0 }),
    ]);
  });

  it('offers only IDs not used by other rows, updating as selections change', async () => {
    const user = userEvent.setup();
    render(<StatefulEditor initial={[makePort(), makePort({ id: '', port: 8889 })]} />);

    expect(optionValues('port-id-select-0')).toEqual(['', 'http', 'jupyter', 'tf']);
    expect(optionValues('port-id-select-1')).toEqual(['', 'jupyter', 'tf']);

    await user.selectOptions(screen.getByTestId('port-id-select-1'), 'jupyter');
    expect(optionValues('port-id-select-0')).toEqual(['', 'http', 'tf']);
    expect(optionValues('port-id-select-1')).toEqual(['', 'jupyter', 'tf']);
  });

  it('flags duplicate IDs loaded from existing data on both rows', () => {
    render(<StatefulEditor initial={[makePort(), makePort({ port: 8889 })]} />);
    expect(screen.getAllByText('ID must be unique')).toHaveLength(2);
    expect(screen.getByTestId('port-id-select-1')).toHaveValue('http');
  });

  it('keeps an undeclared current ID visible as a disabled option', () => {
    render(<StatefulEditor initial={[makePort({ id: 'legacy' })]} />);
    const select = screen.getByTestId('port-id-select-0');
    expect(select).toHaveValue('legacy');
    expect(within(select).getByRole('option', { name: 'legacy (undeclared)' })).toBeDisabled();
  });

  it('shows the missing-declarations error without a free-text ID fallback', async () => {
    const user = userEvent.setup();
    render(<StatefulEditor initial={[makePort()]} declared={[]} />);
    expect(optionValues('port-id-select-0')).toEqual(['', 'http']);
    expect(screen.getAllByText('No ports are declared in the pod template')).toHaveLength(1);

    // A new, untouched row still shows why Save is blocked, but nothing else.
    await user.click(screen.getByTestId('add-port-button'));
    expect(screen.getAllByText('No ports are declared in the pod template')).toHaveLength(2);
    expect(screen.queryByText('Port must be between 1 and 65535')).not.toBeInTheDocument();
  });

  it('links each visible error to its field through aria-describedby', () => {
    render(
      <StatefulEditor initial={[makePort({ id: 'legacy', displayName: 'X', port: 70000 })]} />,
    );
    expect(screen.getByTestId('port-id-select-0')).toHaveAccessibleDescription(
      expect.stringContaining('ID must reference a declared port'),
    );
    expect(screen.getByTestId('port-display-name-input-0')).toHaveAccessibleDescription(
      expect.stringContaining('Display name must be at least 2 characters'),
    );
    expect(screen.getByTestId('port-number-input-0')).toHaveAccessibleDescription(
      expect.stringContaining('Port must be between 1 and 65535'),
    );
  });

  it('leaves valid fields without an error description', () => {
    render(<StatefulEditor initial={[makePort()]} />);
    ['port-id-select-0', 'port-display-name-input-0', 'port-number-input-0'].forEach((id) =>
      expect(screen.getByTestId(id)).not.toHaveAttribute('aria-describedby'),
    );
  });
});

describe('WorkspaceKindFormImageModal port gating', () => {
  const image: WorkspaceKindImageConfigValue = {
    id: 'jupyter-minimal',
    displayName: 'Minimal Notebook',
    description: '',
    image: 'quay.io/jupyter/minimal-notebook:latest',
    hidden: false,
    imagePullPolicy: ImagePullPolicy.IfNotPresent,
    restrictions: { deny: false },
    ports: [makePort()],
  };
  const renderModal = (img: WorkspaceKindImageConfigValue, declared: V1Beta1WorkspaceKindPort[]) =>
    render(
      <WorkspaceKindFormImageModal
        mode="edit"
        isOpen
        onClose={jest.fn()}
        onSubmit={jest.fn()}
        editIndex={0}
        image={img}
        setImage={jest.fn()}
        imageOptions={[img]}
        declaredPorts={declared}
      />,
    );

  it.each([
    ['valid ports', image, declaredPorts, true],
    ['no declared ports', image, [], false],
    ['an invalid port row', { ...image, ports: [makePort({ port: 0 })] }, declaredPorts, false],
    ['no ports', { ...image, ports: [] }, declaredPorts, false],
  ])('Save with %s: enabled=%p', (_, img, declared, enabled) => {
    renderModal(img, declared);
    const save = screen.getByTestId('image-modal-submit-button');
    if (enabled) {
      expect(save).toBeEnabled();
    } else {
      expect(save).toBeDisabled();
    }
  });
});
