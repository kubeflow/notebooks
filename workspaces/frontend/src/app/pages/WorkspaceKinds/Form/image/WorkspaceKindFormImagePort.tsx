import React, { useState } from 'react';
import { Button } from '@patternfly/react-core/dist/esm/components/Button';
import { TextInput } from '@patternfly/react-core/dist/esm/components/TextInput';
import {
  FormSelect,
  FormSelectOption,
} from '@patternfly/react-core/dist/esm/components/FormSelect';
import { HelperText, HelperTextItem } from '@patternfly/react-core/dist/esm/components/HelperText';
import { Table, Thead, Tr, Th, Tbody, Td } from '@patternfly/react-table/dist/esm/components/Table';
import { TrashAltIcon } from '@patternfly/react-icons/dist/esm/icons/trash-alt-icon';
import { WorkspaceKindImagePort } from '~/app/types';
import { V1Beta1WorkspaceKindPort } from '~/generated/data-contracts';
import { EditableTableSection } from '~/app/pages/WorkspaceKinds/Form/EditableRowsTable';
import { validatePort } from '~/app/pages/WorkspaceKinds/Form/helpers';

interface PortRowState {
  touched: boolean;
  portInput: string;
}

interface WorkspaceKindFormImagePortProps {
  ports: WorkspaceKindImagePort[];
  setPorts: (ports: WorkspaceKindImagePort[]) => void;
  declaredPorts?: V1Beta1WorkspaceKindPort[];
}

export const WorkspaceKindFormImagePort: React.FC<WorkspaceKindFormImagePortProps> = ({
  ports,
  setPorts,
  declaredPorts = [],
}) => {
  // Per-row UI state, kept index-aligned with `ports`. `portInput` holds the raw text of the
  // port-number field so intermediate values (e.g. "" or "8" before "88") are not coerced.
  // Rows that exist on first render start touched; added rows show errors after first edit.
  const [rows, setRows] = useState<PortRowState[]>(() =>
    ports.map((p) => ({ touched: true, portInput: String(p.port) })),
  );

  const updateRow = (index: number, update: Partial<PortRowState>) =>
    setRows((prev) => prev.map((r, i) => (i === index ? { ...r, ...update } : r)));

  const updatePort = (index: number, update: Partial<WorkspaceKindImagePort>) => {
    updateRow(index, { touched: true });
    setPorts(ports.map((p, i) => (i === index ? { ...p, ...update } : p)));
  };

  const handlePortNumberChange = (index: number, val: string) => {
    updateRow(index, { portInput: val });
    const num = Number(val);
    updatePort(index, { port: Number.isNaN(num) ? 0 : num });
  };

  const addPort = () => {
    setRows((prev) => [...prev, { touched: false, portInput: '' }]);
    setPorts([...ports, { id: '', displayName: '', port: 0, protocol: 'HTTP' }]);
  };

  const removePort = (index: number) => {
    setRows((prev) => prev.filter((_, i) => i !== index));
    setPorts(ports.filter((_, i) => i !== index));
  };

  return (
    <EditableTableSection
      title="Port Configuration"
      description="Configure the ports where this image will serve from (at least one required)"
      buttonLabel="Port"
      addButtonTestId="add-port-button"
      isExpanded
      onAdd={addPort}
      showRowCount={false}
    >
      {ports.length > 0 && (
        <Table aria-label="Ports table" data-testid="ports-table">
          <Thead>
            <Tr>
              <Th>ID</Th>
              <Th>Display Name</Th>
              <Th>Port</Th>
              <Th screenReaderText="Actions" />
            </Tr>
          </Thead>
          <Tbody>
            {ports.map((p, index) => {
              const row = rows[index] as PortRowState | undefined;
              const isTouched = row?.touched ?? false;
              // Validate every row; touched state only controls which errors are shown.
              const rowErrors = validatePort(p, index, ports, declaredPorts);
              const errors = isTouched ? rowErrors : {};
              const idErrorId = `port-id-error-${index}`;
              const displayNameErrorId = `port-display-name-error-${index}`;
              const portErrorId = `port-number-error-${index}`;
              // Missing declarations block every row, so show that error even before interaction.
              const idError = isTouched || declaredPorts.length === 0 ? rowErrors.id : undefined;
              // Hide IDs assigned to other rows, but keep this row's own selection.
              const idsUsedElsewhere = new Set(
                ports.filter((_, j) => j !== index).map((other) => other.id),
              );
              const selectableIds = declaredPorts.filter(
                (dp) => dp.id === p.id || !idsUsedElsewhere.has(dp.id),
              );
              // Keep an undeclared current ID visible (but not selectable) instead of
              // letting the selector silently display "Select ID".
              const isUndeclaredId = !!p.id && !declaredPorts.some((dp) => dp.id === p.id);

              return (
                <Tr key={index} data-testid={`port-row-${index}`}>
                  <Td dataLabel="ID" data-testid={`port-id-cell-${index}`}>
                    <FormSelect
                      value={p.id}
                      onChange={(_, val) => updatePort(index, { id: val })}
                      aria-label={`Port ID for row ${index}`}
                      id={`port-id-select-${index}`}
                      data-testid={`port-id-select-${index}`}
                      validated={idError ? 'error' : 'default'}
                      aria-describedby={idError ? idErrorId : undefined}
                    >
                      <FormSelectOption value="" label="Select ID" />
                      {isUndeclaredId && (
                        <FormSelectOption value={p.id} label={`${p.id} (undeclared)`} isDisabled />
                      )}
                      {selectableIds.map((dp) => (
                        <FormSelectOption key={dp.id} value={dp.id} label={dp.id} />
                      ))}
                    </FormSelect>
                    {idError && (
                      <HelperText>
                        <HelperTextItem variant="error" id={idErrorId}>
                          {idError}
                        </HelperTextItem>
                      </HelperText>
                    )}
                  </Td>
                  <Td dataLabel="Display Name" data-testid={`port-display-name-cell-${index}`}>
                    <TextInput
                      value={p.displayName}
                      onChange={(_, val) => updatePort(index, { displayName: val })}
                      type="text"
                      aria-label={`Display name for row ${index}`}
                      id={`port-display-name-input-${index}`}
                      data-testid={`port-display-name-input-${index}`}
                      validated={isTouched && errors.displayName ? 'error' : 'default'}
                      aria-describedby={
                        isTouched && errors.displayName ? displayNameErrorId : undefined
                      }
                    />
                    {isTouched && errors.displayName && (
                      <HelperText>
                        <HelperTextItem variant="error" id={displayNameErrorId}>
                          {errors.displayName}
                        </HelperTextItem>
                      </HelperText>
                    )}
                  </Td>
                  <Td dataLabel="Port" data-testid={`port-number-cell-${index}`}>
                    <TextInput
                      value={row?.portInput ?? String(p.port)}
                      onChange={(_, val) => handlePortNumberChange(index, val)}
                      type="number"
                      aria-label={`Port number for row ${index}`}
                      id={`port-number-input-${index}`}
                      data-testid={`port-number-input-${index}`}
                      validated={isTouched && errors.port ? 'error' : 'default'}
                      aria-describedby={isTouched && errors.port ? portErrorId : undefined}
                    />
                    {isTouched && errors.port && (
                      <HelperText>
                        <HelperTextItem variant="error" id={portErrorId}>
                          {errors.port}
                        </HelperTextItem>
                      </HelperText>
                    )}
                  </Td>
                  <Td isActionCell>
                    <Button
                      variant="plain"
                      aria-label={`Remove port ${index}`}
                      icon={<TrashAltIcon />}
                      isDisabled={ports.length <= 1}
                      onClick={() => removePort(index)}
                      data-testid={`port-remove-${index}`}
                    />
                  </Td>
                </Tr>
              );
            })}
          </Tbody>
        </Table>
      )}
    </EditableTableSection>
  );
};
