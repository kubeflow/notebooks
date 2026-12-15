import { validatePortDeclarations } from '~/app/pages/WorkspaceKinds/Form/podTemplate/portDeclarationValidation';
import { V1Beta1ImagePortProtocol } from '~/generated/data-contracts';
import { buildMockWorkspaceKind, buildMockWorkspaceKindUpdate } from '~/shared/mock/mockBuilder';

const template = () => buildMockWorkspaceKindUpdate(buildMockWorkspaceKind()).podTemplate;

describe('WorkspaceKind port declarations', () => {
  it.each(['X', 'Long display name '.repeat(10)])(
    'defers non-empty field format and length to the API',
    (name) => {
      const pod = template();
      pod.ports[1].id = ' An Uppercase Port ID ';
      pod.ports[1].defaultDisplayName = name;
      expect(validatePortDeclarations(pod)).toEqual([]);
    },
  );

  it.each(['', '   '])('requires a non-blank ID and default display name', (blank) => {
    const pod = template();
    pod.ports[1].id = blank;
    pod.ports[1].defaultDisplayName = blank;
    expect(validatePortDeclarations(pod)).toEqual([
      'Port declaration 2: ID is required.',
      'Port declaration 2: default display name is required.',
    ]);
  });

  it('reports duplicate IDs and unsupported YAML protocols', () => {
    const pod = template();
    pod.ports[1] = {
      id: 'http',
      defaultDisplayName: 'X',
      protocol: 'TCP' as V1Beta1ImagePortProtocol,
    };
    expect(validatePortDeclarations(pod)).toEqual([
      expect.stringContaining('already declared'),
      expect.stringContaining('supported protocol'),
    ]);
  });

  it('requires a declaration and identifies every image referencing a removed ID', () => {
    const pod = template();
    pod.ports = [];
    expect(validatePortDeclarations(pod)).toEqual([
      'At least one port declaration is required.',
      ...pod.options.imageConfig.values.map(
        (image) => `Image "${image.id}" references undeclared port "http".`,
      ),
    ]);
  });
});
