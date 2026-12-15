import React, { useState } from 'react';
import { Button } from '@patternfly/react-core/dist/esm/components/Button';
import {
  FormFieldGroup,
  FormFieldGroupHeader,
} from '@patternfly/react-core/dist/esm/components/Form';
import {
  FormSelect,
  FormSelectOption,
} from '@patternfly/react-core/dist/esm/components/FormSelect';
import { Alert } from '@patternfly/react-core/dist/esm/components/Alert';
import { TextInput } from '@patternfly/react-core/dist/esm/components/TextInput';
import { Table, Thead, Tr, Th, Tbody, Td } from '@patternfly/react-table/dist/esm/components/Table';
import { CheckIcon } from '@patternfly/react-icons/dist/esm/icons/check-icon';
import { PencilAltIcon } from '@patternfly/react-icons/dist/esm/icons/pencil-alt-icon';
import { TimesIcon } from '@patternfly/react-icons/dist/esm/icons/times-icon';
import { TrashAltIcon } from '@patternfly/react-icons/dist/esm/icons/trash-alt-icon';
import { V1Beta1ImagePortProtocol, V1Beta1WorkspaceKindPort } from '~/generated/data-contracts';

import { WorkspaceKindImageConfigValue } from '~/app/types';
import { validatePortDeclarationChange } from './portDeclarationValidation';

interface PortDeclarationsProps {
  images: WorkspaceKindImageConfigValue[];
  ports: V1Beta1WorkspaceKindPort[];
  onChange: (ports: V1Beta1WorkspaceKindPort[]) => void;
}

export const WorkspaceKindFormPortDeclarations: React.FC<PortDeclarationsProps> = ({
  ports,
  images,
  onChange,
}) => {
  const [portEdit, setPortEdit] = useState<{
    index: number;
    source: V1Beta1WorkspaceKindPort[];
    draft: V1Beta1WorkspaceKindPort;
  } | null>(null);
  const currentPortEdit = portEdit?.source === ports ? portEdit : null;
  const isNewPort = currentPortEdit?.index === ports.length;
  const rows = currentPortEdit && isNewPort ? [...ports, currentPortEdit.draft] : ports;

  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const cancelEdit = () => {
    setValidationErrors([]);
    setPortEdit(null);
  };
  const changePort = (index: number, draft: V1Beta1WorkspaceKindPort | null) => {
    const errors = validatePortDeclarationChange(ports, index, draft, images);
    if (errors.length) {
      setValidationErrors(errors);
      return;
    }
    const updated = [...ports];
    if (draft) {
      updated[index] = draft;
    } else {
      updated.splice(index, 1);
    }
    onChange(updated);
    cancelEdit();
  };
  const applyPortEdit = () => {
    if (currentPortEdit) {
      changePort(currentPortEdit.index, currentPortEdit.draft);
    }
  };
  const handleKeyDown = (
    event: React.KeyboardEvent<HTMLTableRowElement>,
    editing: {
      index: number;
      source: V1Beta1WorkspaceKindPort[];
      draft: V1Beta1WorkspaceKindPort;
    } | null,
  ) => {
    if (!editing) {
      return;
    }
    if (event.key === 'Escape') {
      cancelEdit();
    }
    if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
      event.preventDefault();
      applyPortEdit();
    }
  };
  return (
    <FormFieldGroup
      aria-label="Port declarations"
      header={
        <FormFieldGroupHeader
          titleText={{ text: 'Port declarations', id: 'port-declarations' }}
          titleDescription="Declare the port IDs available to all images. Set the listening port in each image configuration."
        />
      }
    >
      <Table aria-label="Port declarations" variant="compact">
        <Thead>
          <Tr>
            <Th>ID</Th>
            <Th>Default display name</Th>
            <Th>Protocol</Th>
            <Th screenReaderText="Actions" />
          </Tr>
        </Thead>
        <Tbody>
          {rows.map((port, index) => {
            const editing = currentPortEdit?.index === index ? currentPortEdit : null;
            const prefix = `port-declaration-${index}`;
            return (
              <Tr key={prefix} onKeyDown={(event) => handleKeyDown(event, editing)}>
                <Td dataLabel="ID">
                  {editing ? (
                    <TextInput
                      id={`${prefix}-id`}
                      aria-label="Port ID"
                      autoFocus
                      value={editing.draft.id}
                      onChange={(_, id) =>
                        setPortEdit({ ...editing, draft: { ...editing.draft, id } })
                      }
                    />
                  ) : (
                    port.id
                  )}
                </Td>
                <Td dataLabel="Default display name">
                  {editing ? (
                    <TextInput
                      id={`${prefix}-name`}
                      aria-label="Default display name"
                      value={editing.draft.defaultDisplayName}
                      onChange={(_, defaultDisplayName) =>
                        setPortEdit({ ...editing, draft: { ...editing.draft, defaultDisplayName } })
                      }
                    />
                  ) : (
                    port.defaultDisplayName
                  )}
                </Td>
                <Td dataLabel="Protocol">
                  {editing ? (
                    <FormSelect
                      id={`${prefix}-protocol`}
                      aria-label="Protocol"
                      value={editing.draft.protocol}
                      onChange={(_, protocol) =>
                        setPortEdit({
                          ...editing,
                          draft: {
                            ...editing.draft,
                            protocol: protocol as V1Beta1ImagePortProtocol,
                          },
                        })
                      }
                    >
                      {!Object.values(V1Beta1ImagePortProtocol).includes(
                        editing.draft.protocol,
                      ) && (
                        <FormSelectOption
                          value={editing.draft.protocol}
                          label="Select a supported protocol"
                          isDisabled
                        />
                      )}
                      {Object.values(V1Beta1ImagePortProtocol).map((protocol) => (
                        <FormSelectOption key={protocol} value={protocol} label={protocol} />
                      ))}
                    </FormSelect>
                  ) : (
                    port.protocol
                  )}
                </Td>
                <Td isActionCell modifier="nowrap">
                  {editing ? (
                    <>
                      <Button
                        variant="plain"
                        aria-label="Apply port declaration"
                        onClick={applyPortEdit}
                      >
                        <CheckIcon />
                      </Button>
                      <Button
                        variant="plain"
                        aria-label="Cancel port declaration edit"
                        onClick={cancelEdit}
                      >
                        <TimesIcon />
                      </Button>
                    </>
                  ) : (
                    <Button
                      variant="plain"
                      aria-label={`Edit port declaration ${port.id}`}
                      isDisabled={!!currentPortEdit}
                      onClick={() => {
                        setValidationErrors([]);
                        setPortEdit({ index, source: ports, draft: port });
                      }}
                    >
                      <PencilAltIcon />
                    </Button>
                  )}
                  {index < ports.length && (
                    <Button
                      variant="plain"
                      aria-label={`Remove port declaration ${port.id}`}
                      isDisabled={!!currentPortEdit && !editing}
                      onClick={() => changePort(index, null)}
                    >
                      <TrashAltIcon />
                    </Button>
                  )}
                </Td>
              </Tr>
            );
          })}
        </Tbody>
      </Table>
      {validationErrors.length > 0 && (
        <Alert variant="danger" isInline title="Cannot apply port declaration change" role="alert">
          <ul>
            {validationErrors.map((message) => (
              <li key={message}>{message}</li>
            ))}
          </ul>
        </Alert>
      )}
      <div>
        <Button
          variant="secondary"
          isDisabled={!!currentPortEdit}
          onClick={() => {
            setValidationErrors([]);
            setPortEdit({
              index: ports.length,
              source: ports,
              draft: {
                id: '',
                defaultDisplayName: '',
                protocol: V1Beta1ImagePortProtocol.ImagePortProtocolHTTP,
              },
            });
          }}
        >
          Add port declaration
        </Button>
      </div>
    </FormFieldGroup>
  );
};
