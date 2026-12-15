import {
  V1Beta1ImagePortProtocol,
  V1Beta1WorkspaceKindPodTemplate,
} from '~/generated/data-contracts';

export const validatePortDeclarations = (template: V1Beta1WorkspaceKindPodTemplate): string[] => {
  const errors: string[] = [];
  const ids = new Set<string>();
  if (!Array.isArray(template.ports) || template.ports.length === 0) {
    errors.push('At least one port declaration is required.');
  } else {
    template.ports.forEach((port, index) => {
      const label = `Port declaration ${index + 1}`;
      if (typeof port.id !== 'string' || !port.id.trim()) {
        errors.push(`${label}: ID is required.`);
      } else if (ids.has(port.id)) {
        errors.push(`${label}: ID "${port.id}" is already declared.`);
      } else {
        ids.add(port.id);
      }
      if (typeof port.defaultDisplayName !== 'string' || !port.defaultDisplayName.trim()) {
        errors.push(`${label}: default display name is required.`);
      }
      if (!Object.values(V1Beta1ImagePortProtocol).includes(port.protocol)) {
        errors.push(`${label}: select a supported protocol.`);
      }
    });
  }
  for (const image of template.options.imageConfig.values) {
    for (const port of image.spec.ports) {
      if (!ids.has(port.id)) {
        errors.push(`Image "${image.id}" references undeclared port "${port.id}".`);
      }
    }
  }
  return errors;
};
