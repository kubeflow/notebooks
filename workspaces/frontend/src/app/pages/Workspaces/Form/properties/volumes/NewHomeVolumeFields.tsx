import React from 'react';
import { Button } from '@patternfly/react-core/dist/esm/components/Button';
import {
  FormSelect,
  FormSelectOption,
} from '@patternfly/react-core/dist/esm/components/FormSelect';
import { HelperText, HelperTextItem } from '@patternfly/react-core/dist/esm/components/HelperText';
import { TextInput } from '@patternfly/react-core/dist/esm/components/TextInput';
import useStorageClasses from '~/app/hooks/useStorageClasses';
import { WorkspacesPodVolumeMountValue } from '~/app/types';
import { ResourceInputWrapper } from '~/shared/components/ResourceInputWrapper';
import ThemeAwareFormGroupWrapper from '~/shared/components/ThemeAwareFormGroupWrapper';
import { getNewVolumeError } from '~/app/pages/Workspaces/Form/utils/defaultHomeVolume';

interface NewHomeVolumeFieldsProps {
  namespace: string;
  volume: WorkspacesPodVolumeMountValue;
  usedPvcNames: Set<string>;
  onChange: (volume: WorkspacesPodVolumeMountValue) => void;
  onRemove: () => void;
}

export const NewHomeVolumeFields: React.FC<NewHomeVolumeFieldsProps> = ({
  namespace,
  volume,
  usedPvcNames,
  onChange,
  onRemove,
}) => {
  const { storageClasses } = useStorageClasses(namespace);
  const { newPvc } = volume;
  if (!newPvc) {
    return null;
  }
  // An empty name only means the workspace has not been named yet.
  const error = volume.pvcName ? getNewVolumeError(volume, usedPvcNames) : null;

  return (
    <div data-testid="new-home-volume">
      <ThemeAwareFormGroupWrapper label="Volume Name" isRequired fieldId="home-volume-name">
        <TextInput
          id="home-volume-name"
          data-testid="home-volume-name"
          isRequired
          value={volume.pvcName}
          placeholder="Filled in from the workspace name"
          onChange={(_, pvcName) =>
            onChange({ ...volume, pvcName, newPvc: { ...newPvc, isNameCustom: true } })
          }
        />
      </ThemeAwareFormGroupWrapper>
      <ThemeAwareFormGroupWrapper label="Storage Class" isRequired fieldId="home-volume-class">
        <FormSelect
          id="home-volume-class"
          data-testid="home-volume-class"
          value={newPvc.storageClassName}
          onChange={(_, storageClassName) =>
            onChange({ ...volume, newPvc: { ...newPvc, storageClassName } })
          }
        >
          {storageClasses.map((sc) => (
            <FormSelectOption
              key={sc.name}
              value={sc.name}
              label={sc.displayName || sc.name}
              isDisabled={!sc.canUse}
            />
          ))}
        </FormSelect>
      </ThemeAwareFormGroupWrapper>
      <ThemeAwareFormGroupWrapper label="Storage Size" isRequired fieldId="home-volume-size">
        <ResourceInputWrapper
          type="storage"
          inputId="home-volume-size"
          aria-label="home-volume-size"
          allowEmpty
          value={newPvc.storageSize}
          onChange={(storageSize) => onChange({ ...volume, newPvc: { ...newPvc, storageSize } })}
        />
      </ThemeAwareFormGroupWrapper>
      <ThemeAwareFormGroupWrapper label="Mount Path" fieldId="home-volume-mount-path">
        <TextInput
          id="home-volume-mount-path"
          data-testid="home-volume-mount-path"
          value={volume.mountPath}
          readOnlyVariant="default"
        />
      </ThemeAwareFormGroupWrapper>
      {error && (
        <HelperText>
          <HelperTextItem variant="error" data-testid="home-volume-error">
            {error}
          </HelperTextItem>
        </HelperText>
      )}
      <HelperText>
        <HelperTextItem>The volume is created when you create the workspace.</HelperTextItem>
      </HelperText>
      <Button variant="link" isInline onClick={onRemove} data-testid="remove-home-volume">
        Remove and choose another volume
      </Button>
    </div>
  );
};
