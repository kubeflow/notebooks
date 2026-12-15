import { validatePortDeclarationChange } from '~/app/pages/WorkspaceKinds/Form/podTemplate/portDeclarationValidation';
import { V1Beta1ImagePortProtocol } from '~/generated/data-contracts';
import { buildMockWorkspaceKind } from '~/shared/mock/mockBuilder';

const http = {
  id: 'http',
  defaultDisplayName: 'HTTP',
  protocol: V1Beta1ImagePortProtocol.ImagePortProtocolHTTP,
};
const images = (buildMockWorkspaceKind().podTemplate.options.imageConfig.values ?? []).map(
  (image) => ({
    ...image,
    ports: [{ id: 'http', displayName: 'HTTP', protocol: 'HTTP' as const, port: 8080 }],
  }),
);

describe('port declaration row actions', () => {
  it.each(['', '   '])('requires non-blank fields when adding a row', (blank) => {
    expect(
      validatePortDeclarationChange(
        [http],
        1,
        { ...http, id: blank, defaultDisplayName: blank },
        [],
      ),
    ).toEqual(['ID is required.', 'Default display name is required.']);
  });

  it('checks uniqueness and protocol for the edited row', () => {
    expect(
      validatePortDeclarationChange(
        [http],
        1,
        { ...http, protocol: 'TCP' as V1Beta1ImagePortProtocol },
        [],
      ),
    ).toEqual(['ID "http" is already declared.', 'Select a supported protocol.']);
    expect(
      validatePortDeclarationChange([http], 0, { ...http, defaultDisplayName: 'X' }, images),
    ).toEqual([]);
    expect(
      validatePortDeclarationChange([http], 1, { ...http, id: ' An Uppercase Port ID ' }, images),
    ).toEqual([]);
  });

  it('identifies affected images on rename and deletion', () => {
    const ports = [http, { ...http, id: 'metrics' }];
    const expected = images.map(
      (image) => `Image "${image.id}" still uses port "http". Update its port assignment first.`,
    );
    expect(expected.length).toBeGreaterThan(0);
    expect(validatePortDeclarationChange(ports, 0, { ...http, id: 'web' }, images)).toEqual(
      expected,
    );
    expect(validatePortDeclarationChange(ports, 0, null, images)).toEqual(expected);
    expect(validatePortDeclarationChange(ports, 1, null, images)).toEqual([]);
  });

  it('prevents deleting the last declaration', () => {
    expect(validatePortDeclarationChange([http], 0, null, [])).toEqual([
      'At least one port declaration is required.',
    ]);
  });
});
