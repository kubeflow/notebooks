import { WorkspaceKindImageConfigValue } from '~/app/types';
import { V1Beta1ImagePortProtocol, V1Beta1WorkspaceKindPort } from '~/generated/data-contracts';

export const validatePortDeclarationChange = (
  ports: V1Beta1WorkspaceKindPort[],
  index: number,
  draft: V1Beta1WorkspaceKindPort | null,
  images: WorkspaceKindImageConfigValue[],
): string[] => {
  const errors: string[] = [];
  const otherPorts = ports.filter((_, i) => i !== index);
  if (draft) {
    if (!draft.id.trim()) {
      errors.push('ID is required.');
    } else if (otherPorts.some((port) => port.id === draft.id)) {
      errors.push(`ID "${draft.id}" is already declared.`);
    }
    if (!draft.defaultDisplayName.trim()) {
      errors.push('Default display name is required.');
    }
    if (!Object.values(V1Beta1ImagePortProtocol).includes(draft.protocol)) {
      errors.push('Select a supported protocol.');
    }
  } else if (!otherPorts.length) {
    errors.push('At least one port declaration is required.');
  }

  const oldId = ports[index]?.id;
  if (oldId && oldId !== draft?.id && !otherPorts.some((port) => port.id === oldId)) {
    for (const image of images) {
      if (image.ports?.some((port) => port.id === oldId)) {
        errors.push(
          `Image "${image.id}" still uses port "${oldId}". Update its port assignment first.`,
        );
      }
    }
  }
  return errors;
};
