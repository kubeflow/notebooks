import { mockModArchResponse } from 'mod-arch-core';
import { createWorkspace } from '~/__tests__/cypress/cypress/pages/workspaces/createWorkspace';
import { workspaces } from '~/__tests__/cypress/cypress/pages/workspaces/workspaces';
import {
  redirectConfirmModal,
  secretsCreateModal,
} from '~/__tests__/cypress/cypress/pages/workspaces/workspaceForm';
import { NOTEBOOKS_API_VERSION } from '~/__tests__/cypress/cypress/support/commands/api';
import {
  buildMockNamespace,
  buildMockOptionInfo,
  buildMockPVC,
  buildMockWorkspace,
  buildMockWorkspaceCreate,
  buildMockWorkspaceKind,
} from '~/shared/mock/mockBuilder';
import { interceptListValues } from '~/__tests__/cypress/cypress/utils/testBuilders';
import { navBar } from '~/__tests__/cypress/cypress/pages/components/navBar';
import {
  secretsDetachModal,
  secretsManagement,
} from '~/__tests__/cypress/cypress/pages/workspaces/secretsManagement';
import {
  V1SecretType,
  type OptionsImageConfigValue,
  type OptionsPodConfigValue,
} from '~/generated/data-contracts';

const STEP_NAMES = {
  KIND: 'Workspace Kind',
  IMAGE: 'Image',
  POD_CONFIG: 'Pod Config',
  PROPERTIES: 'Properties',
  SUMMARY: 'Summary',
} as const;

// Helper functions
const navigateToCreateWorkspace = (): void => {
  createWorkspace.visit();
  cy.wait('@getWorkspaceKinds');
};

const selectWorkspaceKind = (kindName: string): void => {
  createWorkspace.selectKind(kindName);
  createWorkspace.assertKindSelected(kindName);
  createWorkspace.clickNext();
};

const selectImage = (imageId: string): void => {
  createWorkspace.checkExtraFilter('showRedirected');
  createWorkspace.checkExtraFilter('showHidden');
  createWorkspace.selectImage(imageId);
  createWorkspace.assertImageSelected(imageId);
  createWorkspace.advancePastRedirectModal();
};

const selectPodConfig = (podConfigId: string): void => {
  createWorkspace.selectPodConfig(podConfigId);
  createWorkspace.assertPodConfigSelected(podConfigId);
  createWorkspace.advancePastRedirectModal();
};

const buildMockImageConfigValue = (
  id: string,
  displayName: string,
  description: string,
): OptionsImageConfigValue => ({
  id,
  displayName,
  description,
  labels: [],
  hidden: false,
  restrictions: { deny: false },
});

const buildMockPodConfigValue = (
  id: string,
  displayName: string,
  description: string,
): OptionsPodConfigValue => ({
  id,
  displayName,
  description,
  labels: [],
  hidden: false,
  restrictions: { deny: false },
  podMetadata: { labels: {}, annotations: {} },
  statefulSetMetadata: { labels: {}, annotations: {} },
});

const completeAllStepsToProperties = (
  kindName: string,
  imageId: string,
  podConfigId: string,
): void => {
  navigateToCreateWorkspace();
  selectWorkspaceKind(kindName);
  selectImage(imageId);
  selectPodConfig(podConfigId);
};

describe('Create workspace', () => {
  const mockNamespace = buildMockNamespace({ name: 'default' });
  const mockWorkspaces = [buildMockWorkspace({})];
  const mockWorkspaceKind = buildMockWorkspaceKind();
  const mockImage = buildMockOptionInfo({
    id: 'jupyterlab_scipy_200',
    displayName: 'jupyter-scipy:v2.0.0',
  });
  const mockPodConfig = buildMockOptionInfo({
    id: 'tiny_cpu',
    displayName: 'Tiny CPU',
  });

  beforeEach(() => {
    cy.interceptApi(
      'GET /api/:apiVersion/namespaces',
      { path: { apiVersion: NOTEBOOKS_API_VERSION } },
      mockModArchResponse([mockNamespace]),
    ).as('getNamespaces');

    cy.interceptApi(
      'GET /api/:apiVersion/workspaces/:namespace',
      { path: { apiVersion: NOTEBOOKS_API_VERSION, namespace: mockNamespace.name } },
      mockModArchResponse(mockWorkspaces),
    ).as('getWorkspaces');

    cy.interceptApi(
      'GET /api/:apiVersion/workspacekinds',
      { path: { apiVersion: NOTEBOOKS_API_VERSION } },
      mockModArchResponse([mockWorkspaceKind]),
    ).as('getWorkspaceKinds');

    interceptListValues(mockWorkspaceKind);

    workspaces.visit();
    cy.wait('@getNamespaces');

    navBar.selectNamespace(mockNamespace.name);
    cy.wait('@getWorkspaces');
  });

  describe('Basic', () => {
    it('should navigate through all steps to create a workspace', () => {
      cy.interceptApi(
        'GET /api/:apiVersion/persistentvolumeclaims/:namespace',
        { path: { apiVersion: NOTEBOOKS_API_VERSION, namespace: mockNamespace.name } },
        mockModArchResponse([buildMockPVC({ name: 'home-pvc' })]),
      ).as('listPVCs');

      workspaces.findCreateWorkspaceButton().click();
      createWorkspace.verifyPageURL();
      cy.wait('@getWorkspaceKinds');

      // Step 1: Select Kind
      createWorkspace.assertProgressStepVisible(STEP_NAMES.KIND);
      createWorkspace.assertNextButtonDisabled();
      createWorkspace.assertPreviousButtonDisabled();

      createWorkspace.selectKind(mockWorkspaceKind.name);
      createWorkspace.assertKindSelected(mockWorkspaceKind.name);
      createWorkspace.assertNextButtonEnabled();

      // Step 2: Select Image
      createWorkspace.clickNext();
      createWorkspace.assertProgressStepVisible(STEP_NAMES.IMAGE);
      createWorkspace.assertPreviousButtonEnabled();
      createWorkspace.assertNextButtonEnabled();

      createWorkspace.checkExtraFilter('showRedirected');
      createWorkspace.checkExtraFilter('showHidden');
      createWorkspace.selectImage(mockImage.id);
      createWorkspace.assertImageSelected(mockImage.id);
      createWorkspace.assertNextButtonEnabled();

      // Step 3: Select Pod Config
      createWorkspace.advancePastRedirectModal();
      createWorkspace.assertProgressStepVisible(STEP_NAMES.POD_CONFIG);
      createWorkspace.assertNextButtonEnabled();

      createWorkspace.selectPodConfig(mockPodConfig.id);
      createWorkspace.assertPodConfigSelected(mockPodConfig.id);
      createWorkspace.assertNextButtonEnabled();

      // Step 4: Properties
      createWorkspace.advancePastRedirectModal();
      createWorkspace.assertProgressStepVisible(STEP_NAMES.PROPERTIES);
      createWorkspace.assertNextButtonDisabled();

      // Attach home volume (required)
      createWorkspace.attachHomeVolume('home-pvc');

      const displayName = 'my-test-workspace';
      const resourceNamePattern = /^my-test-workspace-[a-z0-9]{4}$/;
      createWorkspace.typeDisplayName(displayName);
      createWorkspace.assertNextButtonEnabled();

      // Resource Name is auto-derived from the (already domain-friendly) Display Name,
      // with a random 4-character hash suffix
      let displayedResourceName = '';
      createWorkspace
        .findResourceNameValue()
        .invoke('text')
        .should('match', resourceNamePattern)
        .then((name) => {
          displayedResourceName = name;
        });

      // Step 5: Summary
      createWorkspace.clickNext();
      createWorkspace.assertProgressStepVisible(STEP_NAMES.SUMMARY);
      createWorkspace.assertCreateButtonExists();
      createWorkspace.assertCreateButtonEnabled();

      cy.interceptApi(
        'POST /api/:apiVersion/workspaces/:namespace',
        { path: { apiVersion: NOTEBOOKS_API_VERSION, namespace: mockNamespace.name } },
        mockModArchResponse(
          buildMockWorkspaceCreate({
            // The real backend returns the auto-derived resource name, not the raw display name
            name: 'my-test-workspace-a1b2',
            kind: mockWorkspaceKind.name,
          }),
        ),
      ).as('createWorkspace');

      createWorkspace.clickCreate();

      cy.wait('@createWorkspace').then((interception) => {
        expect(interception.response?.statusCode).to.be.equal(200);
        expect(interception.request.body.data.name).to.equal(displayedResourceName);
        expect(interception.request.body.data).to.have.property('displayName', displayName);
      });

      workspaces.verifyPageURL();
    });

    it('should allow navigation backwards through steps', () => {
      navigateToCreateWorkspace();

      selectWorkspaceKind(mockWorkspaceKind.name);
      selectImage(mockImage.id);

      // Go back to image selection
      createWorkspace.clickPrevious();
      createWorkspace.assertProgressStepVisible(STEP_NAMES.IMAGE);
      createWorkspace.assertExtraFilterChecked('showRedirected');
      createWorkspace.assertExtraFilterChecked('showHidden'); // Both filters are checked from before
      createWorkspace.uncheckExtraFilter('showHidden'); // Uncheck to test the filter behavior
      createWorkspace.findImageCard(mockImage.id).should('not.exist');
      createWorkspace.checkExtraFilter('showHidden');
      createWorkspace.findImageCard(mockImage.id).should('be.visible');

      // Go back to kind selection
      createWorkspace.clickPrevious();
      createWorkspace.assertProgressStepVisible(STEP_NAMES.KIND);
      createWorkspace.assertKindSelected(mockWorkspaceKind.name);
    });

    it('should cancel workspace creation', () => {
      navigateToCreateWorkspace();
      selectWorkspaceKind(mockWorkspaceKind.name);

      createWorkspace.clickCancel();
      workspaces.verifyPageURL();
    });

    it('should validate display name and resource name are required', () => {
      cy.interceptApi(
        'GET /api/:apiVersion/persistentvolumeclaims/:namespace',
        { path: { apiVersion: NOTEBOOKS_API_VERSION, namespace: mockNamespace.name } },
        mockModArchResponse([buildMockPVC({ name: 'home-pvc' })]),
      ).as('listPVCs');

      completeAllStepsToProperties(mockWorkspaceKind.name, mockImage.id, mockPodConfig.id);

      createWorkspace.assertNextButtonDisabled();

      // Attach home volume (required) — Next should still be disabled without a name
      createWorkspace.attachHomeVolume('home-pvc');

      createWorkspace.assertNextButtonDisabled();

      createWorkspace.typeDisplayName('test');
      createWorkspace.assertNextButtonEnabled();

      // Clearing the display name hides the Resource Name field entirely
      createWorkspace.findDisplayNameInput().clear();
      createWorkspace.assertResourceNameFieldNotVisible();
      createWorkspace.assertNextButtonDisabled();
    });

    describe('Display name guardrails', () => {
      beforeEach(() => {
        cy.interceptApi(
          'GET /api/:apiVersion/persistentvolumeclaims/:namespace',
          { path: { apiVersion: NOTEBOOKS_API_VERSION, namespace: mockNamespace.name } },
          mockModArchResponse([buildMockPVC({ name: 'home-pvc' })]),
        ).as('listPVCs');

        completeAllStepsToProperties(mockWorkspaceKind.name, mockImage.id, mockPodConfig.id);
        createWorkspace.attachHomeVolume('home-pvc');
      });

      it('should allow international letters and the full set of sensible punctuation in the display name', () => {
        // cspell:disable-next-line
        createWorkspace.typeDisplayName("José's Café-2.0 (北京) #tag! @site, v1: ~end+x/y?");
        createWorkspace.assertDisplayNameInputValid();
        createWorkspace.assertNextButtonEnabled();
      });

      it('should disable Next when display name contains an emoji', () => {
        createWorkspace.typeDisplayName('bad😀name');
        createWorkspace.assertDisplayNameInputInvalid();
        createWorkspace.assertNextButtonDisabled();
      });

      it('should disable Next when display name contains a code-like character', () => {
        createWorkspace.typeDisplayName('bad<script>name');
        createWorkspace.assertDisplayNameInputInvalid();
        createWorkspace.assertNextButtonDisabled();
      });

      it('should auto-derive a domain-friendly resource name from an alphanumeric display name', () => {
        createWorkspace.typeDisplayName('My Workspace');
        createWorkspace
          .findResourceNameValue()
          .invoke('text')
          .should('match', /^my-workspace-[a-z0-9]{4}$/);
      });

      it('should fall back to a random resource name when the display name has no alphanumeric characters', () => {
        createWorkspace.typeDisplayName('😀😀');
        createWorkspace
          .findResourceNameValue()
          .invoke('text')
          .should('match', /^[a-z]{5,7}-[a-z]{5,7}-[a-z0-9]{4}$/);
      });

      it('should trim leading and trailing spaces from the display name on blur', () => {
        createWorkspace.typeDisplayName('  My Workspace  ');
        createWorkspace.blurDisplayName();
        createWorkspace.assertDisplayName('My Workspace');
      });
    });

    describe('Resource name validation', () => {
      beforeEach(() => {
        cy.interceptApi(
          'GET /api/:apiVersion/persistentvolumeclaims/:namespace',
          { path: { apiVersion: NOTEBOOKS_API_VERSION, namespace: mockNamespace.name } },
          mockModArchResponse([buildMockPVC({ name: 'home-pvc' })]),
        ).as('listPVCs');

        completeAllStepsToProperties(mockWorkspaceKind.name, mockImage.id, mockPodConfig.id);
        createWorkspace.attachHomeVolume('home-pvc');
        createWorkspace.typeDisplayName('seed-name');
        createWorkspace.clickResourceNameEdit();
      });

      it('should disable Next when resource name contains uppercase characters', () => {
        createWorkspace.typeResourceName('MyWorkspace');
        createWorkspace.assertResourceNameInputInvalid();
        createWorkspace.assertNextButtonDisabled();
      });

      it('should disable Next when resource name contains invalid characters', () => {
        createWorkspace.typeResourceName('my_workspace!');
        createWorkspace.assertResourceNameInputInvalid();
        createWorkspace.assertNextButtonDisabled();
      });

      it('should disable Next when resource name starts with a non-alphanumeric character', () => {
        createWorkspace.typeResourceName('-my-workspace');
        createWorkspace.assertResourceNameInputInvalid();
        createWorkspace.assertNextButtonDisabled();
      });

      it('should disable Next when resource name ends with a non-alphanumeric character', () => {
        createWorkspace.typeResourceName('my-workspace-');
        createWorkspace.assertResourceNameInputInvalid();
        createWorkspace.assertNextButtonDisabled();
      });

      it('should disable Next when resource name exceeds 63 characters', () => {
        createWorkspace.typeResourceName('a'.repeat(64));
        createWorkspace.assertResourceNameInputInvalid();
        createWorkspace.assertNextButtonDisabled();
      });

      it('should disable Next when resource name contains a dot', () => {
        createWorkspace.typeResourceName('my-workspace.v1');
        createWorkspace.assertResourceNameInputInvalid();
        createWorkspace.assertResourceNameCriterionInvalid('chars');
        createWorkspace.assertNextButtonDisabled();
      });

      it('should enable Next with a valid resource name', () => {
        createWorkspace.typeResourceName('my-workspace-v1');
        createWorkspace.assertResourceNameInputValid();
        createWorkspace.assertNextButtonEnabled();
      });

      it('should re-enable Next when an invalid resource name is corrected', () => {
        createWorkspace.typeResourceName('Invalid');
        createWorkspace.assertNextButtonDisabled();

        createWorkspace.typeResourceName('valid-name');
        createWorkspace.assertResourceNameInputValid();
        createWorkspace.assertNextButtonEnabled();
      });

      it('should disable Next when a valid resource name is cleared', () => {
        createWorkspace.typeResourceName('valid-name');
        createWorkspace.assertNextButtonEnabled();

        createWorkspace.findResourceNameInput().clear();
        createWorkspace.assertNextButtonDisabled();
      });

      it('should show live pass/fail criteria that update as the resource name changes', () => {
        // The seeded auto-derived name already satisfies every criterion
        createWorkspace.assertResourceNameCriterionValid('length');
        createWorkspace.assertResourceNameCriterionValid('chars');
        createWorkspace.assertResourceNameCriterionValid('start');
        createWorkspace.assertResourceNameCriterionValid('end');

        createWorkspace.typeResourceName('-Invalid_Name-');

        createWorkspace.assertResourceNameCriterionValid('length');
        createWorkspace.assertResourceNameCriterionInvalid('chars');
        createWorkspace.assertResourceNameCriterionInvalid('start');
        createWorkspace.assertResourceNameCriterionInvalid('end');
      });

      it('should lock the resource name against further display-name-driven regeneration once typed', () => {
        createWorkspace.typeResourceName('manually-set-name');

        createWorkspace.typeDisplayName('A Completely Different Name');

        // The editor never closes, so the value is checked directly on the input
        createWorkspace.findResourceNameInput().should('have.value', 'manually-set-name');
      });

      it('should keep the resource name editor open even after pressing Enter', () => {
        createWorkspace.typeResourceName('valid-name{enter}');

        createWorkspace.findResourceNameInput().should('have.value', 'valid-name');
        createWorkspace.findResourceNameText().should('not.exist');
      });
    });

    it('should navigate from workspaces list to create workspace', () => {
      workspaces.visit();

      workspaces.findCreateWorkspaceButton().click();
      cy.wait('@getWorkspaceKinds');

      createWorkspace.verifyPageURL();
      createWorkspace.assertProgressStepVisible(STEP_NAMES.KIND);
    });

    it('should include namespaceFilter in workspace kinds request', () => {
      workspaces.findCreateWorkspaceButton().click();

      cy.wait('@getWorkspaceKinds').then((interception) => {
        expect(interception.request.url).to.include(`namespaceFilter=${mockNamespace.name}`);
      });
    });

    it('should display error alert when workspace creation fails', () => {
      cy.interceptApi(
        'GET /api/:apiVersion/persistentvolumeclaims/:namespace',
        { path: { apiVersion: NOTEBOOKS_API_VERSION, namespace: mockNamespace.name } },
        mockModArchResponse([buildMockPVC({ name: 'home-pvc' })]),
      ).as('listPVCs');

      workspaces.findCreateWorkspaceButton().click();
      cy.wait('@getWorkspaceKinds');

      createWorkspace.selectKind(mockWorkspaceKind.name);
      createWorkspace.clickNext();

      createWorkspace.checkExtraFilter('showRedirected');
      createWorkspace.checkExtraFilter('showHidden');
      createWorkspace.selectImage(mockImage.id);
      createWorkspace.advancePastRedirectModal();

      createWorkspace.selectPodConfig(mockPodConfig.id);
      createWorkspace.advancePastRedirectModal();

      createWorkspace.typeDisplayName('my-test-workspace');

      // Attach home volume (required)
      createWorkspace.attachHomeVolume('home-pvc');

      // Navigate to Summary step
      createWorkspace.clickNext();

      cy.interceptApi(
        'POST /api/:apiVersion/workspaces/:namespace',
        { path: { apiVersion: NOTEBOOKS_API_VERSION, namespace: mockNamespace.name } },
        {
          error: {
            code: '500',
            message: 'An internal server error occurred',
          },
        },
      ).as('createWorkspaceError');

      createWorkspace.clickCreate();

      cy.wait('@createWorkspaceError');

      createWorkspace.assertErrorAlertContainsMessage('Error: An internal server error occurred');

      createWorkspace.verifyPageURL();
    });
  });

  describe('Selection management', () => {
    it('should allow changing image selection', () => {
      const mockImage2 = buildMockOptionInfo({
        id: 'jupyterlab_scipy_210',
        displayName: 'jupyter-scipy:v2.1.0',
      });

      const mockWorkspaceKindWithMultipleImages = buildMockWorkspaceKind({
        podTemplate: {
          ...mockWorkspaceKind.podTemplate,
          options: {
            ...mockWorkspaceKind.podTemplate.options,
            imageConfig: {
              default: mockImage.id,
              values: [
                buildMockImageConfigValue(
                  mockImage.id,
                  mockImage.displayName,
                  'JupyterLab, with SciPy Packages',
                ),
                buildMockImageConfigValue(
                  mockImage2.id,
                  mockImage2.displayName,
                  'JupyterLab, with SciPy Packages v2.1.0',
                ),
              ],
            },
          },
        },
      });

      cy.interceptApi(
        'GET /api/:apiVersion/workspacekinds',
        { path: { apiVersion: NOTEBOOKS_API_VERSION } },
        mockModArchResponse([mockWorkspaceKindWithMultipleImages]),
      ).as('getWorkspaceKindsMultiple');
      interceptListValues(mockWorkspaceKindWithMultipleImages);

      createWorkspace.visit();
      cy.wait('@getWorkspaceKindsMultiple');

      createWorkspace.selectKind(mockWorkspaceKindWithMultipleImages.name);
      createWorkspace.clickNext();

      createWorkspace.checkExtraFilter('showRedirected');
      createWorkspace.checkExtraFilter('showHidden');
      // Select first image
      createWorkspace.selectImage(mockImage.id);
      createWorkspace.assertImageSelected(mockImage.id);

      // Change to second image
      createWorkspace.selectImage(mockImage2.id);
      createWorkspace.assertImageSelected(mockImage2.id);

      // Navigate forward and back to verify selection persists
      createWorkspace.clickNext();
      createWorkspace.clickPrevious();
      createWorkspace.assertImageSelected(mockImage2.id);
    });

    it('should allow changing pod config selection', () => {
      const mockPodConfig2 = buildMockOptionInfo({
        id: 'large_cpu',
        displayName: 'Large CPU',
      });

      const mockWorkspaceKindWithMultiplePodConfigs = buildMockWorkspaceKind({
        podTemplate: {
          ...mockWorkspaceKind.podTemplate,
          options: {
            ...mockWorkspaceKind.podTemplate.options,
            podConfig: {
              default: mockPodConfig.id,
              values: [
                buildMockPodConfigValue(mockPodConfig.id, mockPodConfig.displayName, 'Tiny CPU'),
                buildMockPodConfigValue(mockPodConfig2.id, mockPodConfig2.displayName, 'Large CPU'),
              ],
            },
          },
        },
      });

      cy.interceptApi(
        'GET /api/:apiVersion/workspacekinds',
        { path: { apiVersion: NOTEBOOKS_API_VERSION } },
        mockModArchResponse([mockWorkspaceKindWithMultiplePodConfigs]),
      ).as('getWorkspaceKindsMultiplePodConfigs');
      interceptListValues(mockWorkspaceKindWithMultiplePodConfigs);

      createWorkspace.visit();
      cy.wait('@getWorkspaceKindsMultiplePodConfigs');

      createWorkspace.selectKind(mockWorkspaceKindWithMultiplePodConfigs.name);
      createWorkspace.clickNext();

      createWorkspace.checkExtraFilter('showRedirected');
      createWorkspace.checkExtraFilter('showHidden');
      createWorkspace.selectImage(mockImage.id);
      createWorkspace.advancePastRedirectModal();

      // Select first pod config
      createWorkspace.selectPodConfig(mockPodConfig.id);
      createWorkspace.assertPodConfigSelected(mockPodConfig.id);

      // Change to second pod config
      createWorkspace.selectPodConfig(mockPodConfig2.id);
      createWorkspace.assertPodConfigSelected(mockPodConfig2.id);

      // Navigate forward and back to verify selection persists
      createWorkspace.clickNext();
      createWorkspace.clickPrevious();
      createWorkspace.assertPodConfigSelected(mockPodConfig2.id);
    });

    it('should reset selections when changing workspace kind', () => {
      const mockWorkspaceKind2 = buildMockWorkspaceKind({
        name: 'vscode',
        displayName: 'VS Code',
      });

      cy.interceptApi(
        'GET /api/:apiVersion/workspacekinds',
        { path: { apiVersion: NOTEBOOKS_API_VERSION } },
        mockModArchResponse([mockWorkspaceKind, mockWorkspaceKind2]),
      ).as('getMultipleWorkspaceKinds');
      interceptListValues(mockWorkspaceKind);
      interceptListValues(mockWorkspaceKind2);

      createWorkspace.visit();
      cy.wait('@getMultipleWorkspaceKinds');

      // Select first kind and complete all selections
      createWorkspace.selectKind(mockWorkspaceKind.name);
      createWorkspace.clickNext();

      createWorkspace.checkExtraFilter('showRedirected');
      createWorkspace.checkExtraFilter('showHidden');
      createWorkspace.selectImage(mockImage.id);
      createWorkspace.advancePastRedirectModal();

      createWorkspace.selectPodConfig(mockPodConfig.id);

      // Go back to kind selection
      createWorkspace.clickPrevious();
      createWorkspace.clickPrevious();

      // Select different kind
      createWorkspace.selectKind(mockWorkspaceKind2.name);
      createWorkspace.clickNext();

      createWorkspace.assertNextButtonEnabled();
    });
  });

  describe('Edge cases', () => {
    it('should handle empty workspace kinds list', () => {
      cy.interceptApi(
        'GET /api/:apiVersion/workspacekinds',
        { path: { apiVersion: NOTEBOOKS_API_VERSION } },
        mockModArchResponse([]),
      ).as('getEmptyWorkspaceKinds');

      createWorkspace.visit();
      cy.wait('@getEmptyWorkspaceKinds');

      // Verify empty state is shown
      createWorkspace.assertEmptyStateVisible();
    });

    it('should handle single workspace kind', () => {
      createWorkspace.visit();
      cy.wait('@getWorkspaceKinds');

      // With a single workspace kind, verify it can be selected
      createWorkspace.selectKind(mockWorkspaceKind.name);
      createWorkspace.assertKindSelected(mockWorkspaceKind.name);
      createWorkspace.assertNextButtonEnabled();
    });

    it('should handle workspace kind with single image option', () => {
      const mockWorkspaceKindSingleImage = buildMockWorkspaceKind({
        podTemplate: {
          ...mockWorkspaceKind.podTemplate,
          options: {
            ...mockWorkspaceKind.podTemplate.options,
            imageConfig: {
              default: mockImage.id,
              values: [
                buildMockImageConfigValue(
                  mockImage.id,
                  mockImage.displayName,
                  'JupyterLab, with SciPy Packages',
                ),
              ],
            },
          },
        },
      });

      cy.interceptApi(
        'GET /api/:apiVersion/workspacekinds',
        { path: { apiVersion: NOTEBOOKS_API_VERSION } },
        mockModArchResponse([mockWorkspaceKindSingleImage]),
      ).as('getWorkspaceKindsSingleImage');
      interceptListValues(mockWorkspaceKindSingleImage);

      createWorkspace.visit();
      cy.wait('@getWorkspaceKindsSingleImage');

      createWorkspace.selectKind(mockWorkspaceKindSingleImage.name);
      createWorkspace.clickNext();

      createWorkspace.checkExtraFilter('showRedirected');
      createWorkspace.checkExtraFilter('showHidden');
      // Select the single available image
      createWorkspace.selectImage(mockImage.id);
      createWorkspace.assertImageSelected(mockImage.id);
      createWorkspace.assertNextButtonEnabled();
    });

    it('should show denied workspace kind as disabled and unselectable', () => {
      const deniedKind = buildMockWorkspaceKind({
        name: 'denied-kind',
        displayName: 'Denied Kind',
        restrictions: {
          deny: true,
          denyMessage: { text: 'This workspace kind is currently unavailable.' },
        },
      });

      cy.interceptApi(
        'GET /api/:apiVersion/workspacekinds',
        { path: { apiVersion: NOTEBOOKS_API_VERSION } },
        mockModArchResponse([mockWorkspaceKind, deniedKind]),
      ).as('getWorkspaceKindsWithDenied');

      createWorkspace.visit();
      cy.wait('@getWorkspaceKindsWithDenied');

      createWorkspace.assertCardIsDisabled(deniedKind.name);
      createWorkspace.assertCardHasNoSelectableAction(deniedKind.name);
      createWorkspace.assertCardIsNotSelected(deniedKind.name);

      // Non-denied kind should still be selectable
      createWorkspace.assertCardIsNotDisabled(mockWorkspaceKind.name);
      createWorkspace.selectKind(mockWorkspaceKind.name);
      createWorkspace.assertKindSelected(mockWorkspaceKind.name);
    });

    it('should handle workspace kind with single pod config option', () => {
      const mockWorkspaceKindSinglePodConfig = buildMockWorkspaceKind({
        podTemplate: {
          ...mockWorkspaceKind.podTemplate,
          options: {
            ...mockWorkspaceKind.podTemplate.options,
            podConfig: {
              default: mockPodConfig.id,
              values: [
                buildMockPodConfigValue(mockPodConfig.id, mockPodConfig.displayName, 'Tiny CPU'),
              ],
            },
          },
        },
      });

      cy.interceptApi(
        'GET /api/:apiVersion/workspacekinds',
        { path: { apiVersion: NOTEBOOKS_API_VERSION } },
        mockModArchResponse([mockWorkspaceKindSinglePodConfig]),
      ).as('getWorkspaceKindsSinglePodConfig');
      interceptListValues(mockWorkspaceKindSinglePodConfig);

      createWorkspace.visit();
      cy.wait('@getWorkspaceKindsSinglePodConfig');

      createWorkspace.selectKind(mockWorkspaceKindSinglePodConfig.name);
      createWorkspace.clickNext();

      createWorkspace.checkExtraFilter('showRedirected');
      createWorkspace.checkExtraFilter('showHidden');
      createWorkspace.selectImage(mockImage.id);
      createWorkspace.advancePastRedirectModal();

      // Select the single available pod config
      createWorkspace.selectPodConfig(mockPodConfig.id);
      createWorkspace.assertPodConfigSelected(mockPodConfig.id);
      createWorkspace.assertNextButtonEnabled();
    });
  });

  describe('Filter', () => {
    const mockWorkspaceKind2 = buildMockWorkspaceKind({
      name: 'vscode',
      displayName: 'VS Code',
    });

    const mockImage2 = buildMockOptionInfo({
      id: 'jupyterlab_scipy_210',
      displayName: 'jupyter-scipy:v2.1.0',
    });

    const mockPodConfig2 = buildMockOptionInfo({
      id: 'large_cpu',
      displayName: 'Large CPU',
    });

    const mockWorkspaceKindWithMultipleOptions = buildMockWorkspaceKind({
      podTemplate: {
        ...mockWorkspaceKind.podTemplate,
        options: {
          imageConfig: {
            default: mockImage.id,
            values: [
              buildMockImageConfigValue(
                mockImage.id,
                mockImage.displayName,
                'JupyterLab, with SciPy Packages',
              ),
              buildMockImageConfigValue(
                mockImage2.id,
                mockImage2.displayName,
                'JupyterLab, with SciPy Packages v2.1.0',
              ),
            ],
          },
          podConfig: {
            default: mockPodConfig.id,
            values: [
              buildMockPodConfigValue(mockPodConfig.id, mockPodConfig.displayName, 'Tiny CPU'),
              buildMockPodConfigValue(mockPodConfig2.id, mockPodConfig2.displayName, 'Large CPU'),
            ],
          },
        },
      },
    });

    describe('Workspace kind filter', () => {
      beforeEach(() => {
        cy.interceptApi(
          'GET /api/:apiVersion/workspacekinds',
          { path: { apiVersion: NOTEBOOKS_API_VERSION } },
          mockModArchResponse([mockWorkspaceKind, mockWorkspaceKind2]),
        ).as('getMultipleWorkspaceKinds');
      });

      it('should filter workspace kinds by name', () => {
        createWorkspace.visit();
        cy.wait('@getMultipleWorkspaceKinds');

        createWorkspace.assertCardVisible(mockWorkspaceKind.name);
        createWorkspace.assertCardVisible(mockWorkspaceKind2.name);

        createWorkspace.typeKindFilter(mockWorkspaceKind.displayName);

        createWorkspace.assertCardVisible(mockWorkspaceKind.name);
        createWorkspace.assertCardNotVisible(mockWorkspaceKind2.name);
      });

      it('should filter workspace kinds by partial name match', () => {
        createWorkspace.visit();
        cy.wait('@getMultipleWorkspaceKinds');

        createWorkspace.typeKindFilter('VS');

        createWorkspace.assertCardNotVisible(mockWorkspaceKind.name);
        createWorkspace.assertCardVisible(mockWorkspaceKind2.name);
      });

      it('should show no results when filter matches nothing', () => {
        createWorkspace.visit();
        cy.wait('@getMultipleWorkspaceKinds');

        createWorkspace.typeKindFilter('NonExistentKind');

        createWorkspace.assertNoResultsFound();
      });

      it('should clear filter and show all kinds', () => {
        createWorkspace.visit();
        cy.wait('@getMultipleWorkspaceKinds');

        createWorkspace.typeKindFilter(mockWorkspaceKind.displayName);
        createWorkspace.assertCardNotVisible(mockWorkspaceKind2.name);

        createWorkspace.clearKindFilter();

        createWorkspace.assertCardVisible(mockWorkspaceKind.name);
        createWorkspace.assertCardVisible(mockWorkspaceKind2.name);
      });
    });

    describe('Image filter', () => {
      beforeEach(() => {
        cy.interceptApi(
          'GET /api/:apiVersion/workspacekinds',
          { path: { apiVersion: NOTEBOOKS_API_VERSION } },
          mockModArchResponse([mockWorkspaceKindWithMultipleOptions]),
        ).as('getWorkspaceKindsWithOptions');
        interceptListValues(mockWorkspaceKindWithMultipleOptions);
      });

      it('should filter images by name', () => {
        createWorkspace.visit();
        cy.wait('@getWorkspaceKindsWithOptions');

        createWorkspace.selectKind(mockWorkspaceKindWithMultipleOptions.name);
        createWorkspace.clickNext();

        createWorkspace.assertCardVisible(mockImage.id);
        createWorkspace.assertCardVisible(mockImage2.id);

        createWorkspace.typeImageFilter('v2.0.0');

        createWorkspace.assertCardVisible(mockImage.id);
        createWorkspace.assertCardNotVisible(mockImage2.id);
      });

      it('should filter images by id', () => {
        createWorkspace.visit();
        cy.wait('@getWorkspaceKindsWithOptions');

        createWorkspace.selectKind(mockWorkspaceKindWithMultipleOptions.name);
        createWorkspace.clickNext();

        createWorkspace.typeImageFilter('210');

        createWorkspace.assertCardNotVisible(mockImage.id);
        createWorkspace.assertCardVisible(mockImage2.id);
      });

      it('should show no results when image filter matches nothing', () => {
        createWorkspace.visit();
        cy.wait('@getWorkspaceKindsWithOptions');

        createWorkspace.selectKind(mockWorkspaceKindWithMultipleOptions.name);
        createWorkspace.clickNext();

        createWorkspace.typeImageFilter('NonExistentImage');

        createWorkspace.assertNoResultsFound();
      });
    });

    describe('Pod config filter', () => {
      beforeEach(() => {
        cy.interceptApi(
          'GET /api/:apiVersion/workspacekinds',
          { path: { apiVersion: NOTEBOOKS_API_VERSION } },
          mockModArchResponse([mockWorkspaceKindWithMultipleOptions]),
        ).as('getWorkspaceKindsWithOptions');
        interceptListValues(mockWorkspaceKindWithMultipleOptions);
      });

      it('should filter pod configs by name', () => {
        createWorkspace.visit();
        cy.wait('@getWorkspaceKindsWithOptions');

        createWorkspace.selectKind(mockWorkspaceKindWithMultipleOptions.name);
        createWorkspace.clickNext();

        createWorkspace.checkExtraFilter('showRedirected');
        createWorkspace.checkExtraFilter('showHidden');
        createWorkspace.selectImage(mockImage.id);
        createWorkspace.clickNext();

        createWorkspace.assertCardVisible(mockPodConfig.id);
        createWorkspace.assertCardVisible(mockPodConfig2.id);

        createWorkspace.typePodConfigFilter('Tiny');

        createWorkspace.assertCardVisible(mockPodConfig.id);
        createWorkspace.assertCardNotVisible(mockPodConfig2.id);
      });

      it('should filter pod configs by id', () => {
        createWorkspace.visit();
        cy.wait('@getWorkspaceKindsWithOptions');

        createWorkspace.selectKind(mockWorkspaceKindWithMultipleOptions.name);
        createWorkspace.clickNext();

        createWorkspace.checkExtraFilter('showRedirected');
        createWorkspace.checkExtraFilter('showHidden');
        createWorkspace.selectImage(mockImage.id);
        createWorkspace.clickNext();

        createWorkspace.typePodConfigFilter('large');

        createWorkspace.assertCardNotVisible(mockPodConfig.id);
        createWorkspace.assertCardVisible(mockPodConfig2.id);
      });

      it('should show no results when pod config filter matches nothing', () => {
        createWorkspace.visit();
        cy.wait('@getWorkspaceKindsWithOptions');

        createWorkspace.selectKind(mockWorkspaceKindWithMultipleOptions.name);
        createWorkspace.clickNext();

        createWorkspace.checkExtraFilter('showRedirected');
        createWorkspace.checkExtraFilter('showHidden');
        createWorkspace.selectImage(mockImage.id);
        createWorkspace.clickNext();

        createWorkspace.typePodConfigFilter('NonExistentPodConfig');

        createWorkspace.assertNoResultsFound();
      });

      it('should clear filter using clear all filters button', () => {
        createWorkspace.visit();
        cy.wait('@getWorkspaceKindsWithOptions');

        createWorkspace.selectKind(mockWorkspaceKindWithMultipleOptions.name);
        createWorkspace.clickNext();

        createWorkspace.checkExtraFilter('showRedirected');
        createWorkspace.checkExtraFilter('showHidden');
        createWorkspace.selectImage(mockImage.id);
        createWorkspace.clickNext();

        createWorkspace.typePodConfigFilter('Tiny');
        createWorkspace.assertCardNotVisible(mockPodConfig2.id);

        createWorkspace.clickClearAllFilters();

        createWorkspace.assertCardVisible(mockPodConfig.id);
        createWorkspace.assertCardVisible(mockPodConfig2.id);
      });
    });

    describe('Filter with regex', () => {
      beforeEach(() => {
        cy.interceptApi(
          'GET /api/:apiVersion/workspacekinds',
          { path: { apiVersion: NOTEBOOKS_API_VERSION } },
          mockModArchResponse([mockWorkspaceKind, mockWorkspaceKind2]),
        ).as('getMultipleWorkspaceKinds');
      });

      it('should support regex pattern in filter', () => {
        createWorkspace.visit();
        cy.wait('@getMultipleWorkspaceKinds');

        createWorkspace.typeKindFilter('JupyterLab|VS Code');

        createWorkspace.assertCardVisible(mockWorkspaceKind.name);
        createWorkspace.assertCardVisible(mockWorkspaceKind2.name);
      });

      it('should support case insensitive filter', () => {
        createWorkspace.visit();
        cy.wait('@getMultipleWorkspaceKinds');

        createWorkspace.typeKindFilter('jupyterlab');

        createWorkspace.assertCardVisible(mockWorkspaceKind.name);
        createWorkspace.assertCardNotVisible(mockWorkspaceKind2.name);
      });
    });
  });

  describe('Secrets Creation Modal', () => {
    const navigateToPropertiesStep = () => {
      completeAllStepsToProperties(mockWorkspaceKind.name, mockImage.id, mockPodConfig.id);
    };

    const openSecretsCreationModal = () => {
      navigateToPropertiesStep();
      createWorkspace.expandSecretsSection();
      createWorkspace.clickAttachNewSecret();
    };

    beforeEach(() => {
      cy.interceptApi(
        'GET /api/:apiVersion/secrets/:namespace',
        { path: { apiVersion: NOTEBOOKS_API_VERSION, namespace: mockNamespace.name } },
        mockModArchResponse([]),
      ).as('listSecrets');
    });

    describe('Basic functionality', () => {
      it('should open and close the secrets creation modal', () => {
        navigateToPropertiesStep();

        // Open modal
        createWorkspace.expandSecretsSection();
        createWorkspace.clickAttachNewSecret();
        secretsCreateModal.assertModalExists();
        secretsCreateModal.find().contains('Attach New Secret').should('be.visible');

        // Close modal via Cancel button
        secretsCreateModal.clickCancel();
        secretsCreateModal.assertModalNotExists();
      });

      it('should display helper text for secret name field', () => {
        openSecretsCreationModal();

        secretsCreateModal.assertHelperTextVisible();
      });

      it('should display secret type as Opaque and disabled', () => {
        openSecretsCreationModal();

        secretsCreateModal.assertSecretTypeDisabled();
        secretsCreateModal.assertSecretTypeValue('Opaque');
      });

      it('should have Create button enabled initially', () => {
        openSecretsCreationModal();

        secretsCreateModal.assertCreateButtonEnabled();
      });
    });

    describe('Form validation', () => {
      it('should validate secret name is required', () => {
        openSecretsCreationModal();

        // Try to submit without secret name
        secretsCreateModal.clickCreate();

        secretsCreateModal.assertErrorAlertContainsMessage('Secret name is required');
      });

      it('should validate secret name format - invalid characters', () => {
        openSecretsCreationModal();

        secretsCreateModal.typeSecretName('Invalid_Secret_Name');
        secretsCreateModal.typeKey(0, 'key1');
        secretsCreateModal.typeValue(0, 'value1');

        secretsCreateModal.clickCreate();

        secretsCreateModal.assertErrorAlertContainsMessage(
          'Secret name must consist of lower case alphanumeric characters',
        );
      });

      it('should validate secret name format - must start with alphanumeric', () => {
        openSecretsCreationModal();

        secretsCreateModal.typeSecretName('-invalid-secret');
        secretsCreateModal.typeKey(0, 'key1');
        secretsCreateModal.typeValue(0, 'value1');

        secretsCreateModal.clickCreate();

        secretsCreateModal.assertErrorAlertContainsMessage(
          'Secret name must consist of lower case alphanumeric characters',
        );
      });

      it('should validate secret name format - must end with alphanumeric', () => {
        openSecretsCreationModal();

        secretsCreateModal.typeSecretName('invalid-secret-');
        secretsCreateModal.typeKey(0, 'key1');
        secretsCreateModal.typeValue(0, 'value1');

        secretsCreateModal.clickCreate();

        secretsCreateModal.assertErrorAlertContainsMessage(
          'Secret name must consist of lower case alphanumeric characters',
        );
      });

      it('should validate key is required', () => {
        openSecretsCreationModal();

        secretsCreateModal.typeSecretName('valid-secret-name');
        // Don't fill in key
        secretsCreateModal.typeValue(0, 'value1');

        secretsCreateModal.clickCreate();

        secretsCreateModal.assertErrorAlertContainsMessage('Key is required');
      });

      it('should allow an empty secret value', () => {
        const secretName = 'empty-value-secret';
        cy.interceptApi(
          'POST /api/:apiVersion/secrets/:namespace',
          { path: { apiVersion: NOTEBOOKS_API_VERSION, namespace: mockNamespace.name } },
          mockModArchResponse({
            name: secretName,
            type: V1SecretType.SecretTypeOpaque,
            immutable: false,
            contents: { key1: {} },
          }),
        ).as('createSecret');

        openSecretsCreationModal();

        secretsCreateModal.typeSecretName(secretName);
        secretsCreateModal.typeKey(0, 'key1');
        secretsCreateModal.assertValueValue(0, '');

        secretsCreateModal.clickCreate();

        cy.wait('@createSecret').then(({ request }) => {
          expect(request.body.data.contents).to.deep.equal({ key1: { base64: '' } });
        });
        secretsCreateModal.assertModalNotExists();
      });

      it('should validate key format - invalid characters', () => {
        openSecretsCreationModal();

        secretsCreateModal.typeSecretName('valid-secret-name');
        secretsCreateModal.typeKey(0, 'invalid key!');
        secretsCreateModal.typeValue(0, 'value1');

        secretsCreateModal.clickCreate();

        secretsCreateModal.assertErrorAlertContainsMessage(
          'Key must consist of alphanumeric characters, hyphens, underscores, or dots',
        );
      });

      it('should validate duplicate keys are not allowed', () => {
        openSecretsCreationModal();

        secretsCreateModal.typeSecretName('valid-secret-name');
        secretsCreateModal.typeKey(0, 'key1');
        secretsCreateModal.typeValue(0, 'value1');

        // Add another key-value pair with duplicate key
        secretsCreateModal.clickAddKeyValuePair();
        secretsCreateModal.typeKey(1, 'key1');
        secretsCreateModal.typeValue(1, 'value2');

        secretsCreateModal.clickCreate();

        secretsCreateModal.assertErrorAlertContainsMessage('Duplicate keys are not allowed');
      });

      it('should show the validation error in the modal footer, next to the action buttons', () => {
        openSecretsCreationModal();

        secretsCreateModal.clickCreate();

        secretsCreateModal.assertErrorAlertContainsMessage('Secret name is required');
        secretsCreateModal.assertErrorAlertInFooter();
      });

      it('should update the validation error as the form is corrected, then clear it', () => {
        openSecretsCreationModal();

        // Nothing is shown before the first submit attempt
        secretsCreateModal.assertErrorAlertNotExists();
        secretsCreateModal.clickCreate();
        secretsCreateModal.assertErrorAlertContainsMessage('Secret name is required');

        // From then on the error follows the current values
        secretsCreateModal.typeSecretName('valid-secret-name');
        secretsCreateModal.assertErrorAlertContainsMessage('Key is required (pair 1)');
        secretsCreateModal.typeKey(0, 'key1');
        secretsCreateModal.assertErrorAlertNotExists();
      });
    });

    describe('Key-value pairs management', () => {
      it('should add a new key-value pair', () => {
        openSecretsCreationModal();

        secretsCreateModal.assertKeyValuePairCount(1);

        secretsCreateModal.clickAddKeyValuePair();

        secretsCreateModal.assertKeyValuePairCount(2);
      });

      it('should remove a key-value pair when multiple pairs exist', () => {
        openSecretsCreationModal();

        // Add a second pair
        secretsCreateModal.clickAddKeyValuePair();
        secretsCreateModal.assertKeyValuePairCount(2);

        // Remove the second pair
        secretsCreateModal.clickRemoveKeyValuePair(1);
        secretsCreateModal.assertKeyValuePairCount(1);
      });

      it('should not allow removing the last key-value pair', () => {
        openSecretsCreationModal();

        secretsCreateModal.assertRemoveButtonDisabled(0);
      });

      it('should enable remove button when multiple pairs exist', () => {
        openSecretsCreationModal();

        secretsCreateModal.clickAddKeyValuePair();
        secretsCreateModal.assertRemoveButtonEnabled(0);
        secretsCreateModal.assertRemoveButtonEnabled(1);
      });
    });

    describe('Secret creation', () => {
      it('should successfully create a secret with valid data', () => {
        const secretName = 'test-secret';
        const key1 = 'username';
        const value1 = '日本語🔑 café';
        const key2 = 'password';
        const value2 = 'secret123';

        const mockSecretResponse = {
          name: secretName,
          type: V1SecretType.SecretTypeOpaque,
          immutable: false,
          contents: {
            [key1]: {},
            [key2]: {},
          },
        };

        cy.interceptApi(
          'POST /api/:apiVersion/secrets/:namespace',
          { path: { apiVersion: NOTEBOOKS_API_VERSION, namespace: mockNamespace.name } },
          mockModArchResponse(mockSecretResponse),
        ).as('createSecret');

        // Mock getSecret for lazy loading key/value pairs on row expand
        cy.intercept(
          'GET',
          `/api/${NOTEBOOKS_API_VERSION}/secrets/${mockNamespace.name}/${secretName}`,
          { data: mockSecretResponse },
        ).as('getSecret');

        openSecretsCreationModal();

        secretsCreateModal.typeSecretName(secretName);
        secretsCreateModal.typeKey(0, key1);
        secretsCreateModal.typeValue(0, value1);

        // Add second key-value pair
        secretsCreateModal.clickAddKeyValuePair();
        secretsCreateModal.typeKey(1, key2);
        secretsCreateModal.typeValue(1, value2);

        secretsCreateModal.clickCreate();

        cy.wait('@createSecret').then((interception) => {
          expect(interception.request.body.data.name).to.equal(secretName);
          expect(interception.request.body.data.type).to.equal('Opaque');
          expect(interception.request.body.data.contents[key1].base64).to.equal(
            Cypress.Buffer.from(value1, 'utf8').toString('base64'),
          );
          expect(interception.request.body.data.contents[key2].base64).to.equal(btoa(value2));
        });

        // Modal should close
        secretsCreateModal.assertModalNotExists();
      });

      it('should add created secret to the secrets table', () => {
        const secretName = 'my-new-secret';

        const mockSecretResponse = {
          name: secretName,
          type: V1SecretType.SecretTypeOpaque,
          immutable: false,
          contents: {
            key1: {},
          },
        };

        cy.interceptApi(
          'POST /api/:apiVersion/secrets/:namespace',
          { path: { apiVersion: NOTEBOOKS_API_VERSION, namespace: mockNamespace.name } },
          mockModArchResponse(mockSecretResponse),
        ).as('createSecret');

        // Mock getSecret for lazy loading key/value pairs on row expand
        cy.intercept(
          'GET',
          `/api/${NOTEBOOKS_API_VERSION}/secrets/${mockNamespace.name}/${secretName}`,
          { data: mockSecretResponse },
        ).as('getSecret');

        openSecretsCreationModal();

        secretsCreateModal.typeSecretName(secretName);
        secretsCreateModal.typeKey(0, 'key1');
        secretsCreateModal.typeValue(0, 'value1');

        secretsCreateModal.clickCreate();

        cy.wait('@createSecret');

        // Verify secret appears in the table
        cy.contains('td', secretName).should('exist');
        cy.contains('td', `/secrets/${secretName}`).should('exist');
      });

      it('should handle API error when creating secret', () => {
        const secretName = 'test-secret';

        cy.interceptApi(
          'POST /api/:apiVersion/secrets/:namespace',
          { path: { apiVersion: NOTEBOOKS_API_VERSION, namespace: mockNamespace.name } },
          {
            error: {
              code: '409',
              message: 'Secret already exists',
            },
          },
        ).as('createSecretError');

        openSecretsCreationModal();

        secretsCreateModal.typeSecretName(secretName);
        secretsCreateModal.typeKey(0, 'key1');
        secretsCreateModal.typeValue(0, 'value1');

        secretsCreateModal.clickCreate();

        cy.wait('@createSecretError');

        // Error alert should be displayed (axios error message)
        secretsCreateModal.assertErrorAlertContainsMessage('Request failed with status code 409');
        // Modal should remain open
        secretsCreateModal.assertModalExists();
      });

      it('should show a failed create in the modal footer and clear it once the form is edited', () => {
        cy.interceptApi(
          'POST /api/:apiVersion/secrets/:namespace',
          { path: { apiVersion: NOTEBOOKS_API_VERSION, namespace: mockNamespace.name } },
          {
            error: {
              code: '409',
              message: 'Secret already exists',
            },
          },
        ).as('createSecretError');

        openSecretsCreationModal();

        secretsCreateModal.typeSecretName('test-secret');
        secretsCreateModal.typeKey(0, 'key1');
        secretsCreateModal.typeValue(0, 'value1');
        secretsCreateModal.clickCreate();
        cy.wait('@createSecretError');

        secretsCreateModal.assertErrorAlertContainsMessage('Request failed with status code 409');
        secretsCreateModal.assertErrorAlertInFooter();

        // Editing the form clears the failure from the last attempt; the modal stays open
        secretsCreateModal.appendToSecretName('-2');
        secretsCreateModal.assertErrorAlertNotExists();
        secretsCreateModal.assertModalExists();
      });

      it('should reset form after successful creation', () => {
        const secretName = 'reset-test-secret';

        const mockSecretResponse = {
          name: secretName,
          type: V1SecretType.SecretTypeOpaque,
          immutable: false,
          contents: {
            key1: {},
          },
        };

        cy.interceptApi(
          'POST /api/:apiVersion/secrets/:namespace',
          { path: { apiVersion: NOTEBOOKS_API_VERSION, namespace: mockNamespace.name } },
          mockModArchResponse(mockSecretResponse),
        ).as('createSecret');

        // Mock getSecret for lazy loading key/value pairs on row expand
        cy.intercept(
          'GET',
          `/api/${NOTEBOOKS_API_VERSION}/secrets/${mockNamespace.name}/${secretName}`,
          { data: mockSecretResponse },
        ).as('getSecret');

        openSecretsCreationModal();

        secretsCreateModal.typeSecretName(secretName);
        secretsCreateModal.typeKey(0, 'key1');
        secretsCreateModal.typeValue(0, 'value1');

        secretsCreateModal.clickCreate();

        cy.wait('@createSecret');

        // Modal should close
        secretsCreateModal.assertModalNotExists();

        // Open modal again
        createWorkspace.clickAttachNewSecret();
        secretsCreateModal.assertModalExists();

        // Form should be reset
        secretsCreateModal.assertSecretNameValue('');
        secretsCreateModal.assertKeyValue(0, '');
        secretsCreateModal.assertValueValue(0, '');
      });
    });

    describe('Home Volume validation', () => {
      it('should display required helper when no home volume is mounted', () => {
        completeAllStepsToProperties(mockWorkspaceKind.name, mockImage.id, mockPodConfig.id);

        cy.findByTestId('workspace-home-volume-required-helper').should('be.visible');
        cy.findByTestId('workspace-home-volume-required-helper').should(
          'contain.text',
          'Mounting a home volume is required.',
        );
      });
    });

    describe('Secret removal flows', () => {
      it('should trigger API call when removing a created secret', () => {
        const secretName = 'created-secret-to-remove';
        const key1 = 'API_KEY';
        const value1 = 'secret-value-123';

        const mockSecretResponse = {
          name: secretName,
          type: V1SecretType.SecretTypeOpaque,
          immutable: false,
          contents: {
            [key1]: {},
          },
        };

        // Mock createSecret API
        cy.interceptApi(
          'POST /api/:apiVersion/secrets/:namespace',
          { path: { apiVersion: NOTEBOOKS_API_VERSION, namespace: mockNamespace.name } },
          mockModArchResponse(mockSecretResponse),
        ).as('createSecret');

        // Mock getSecret for the SecretsViewPopover
        cy.intercept(
          'GET',
          `/api/${NOTEBOOKS_API_VERSION}/secrets/${mockNamespace.name}/${secretName}`,
          { data: mockSecretResponse },
        ).as('getSecret');

        // Mock deleteSecret API call
        cy.intercept(
          'DELETE',
          `/api/${NOTEBOOKS_API_VERSION}/secrets/${mockNamespace.name}/${secretName}`,
          {
            statusCode: 200,
            body: { data: {} },
          },
        ).as('deleteSecret');

        navigateToPropertiesStep();
        createWorkspace.expandSecretsSection();

        // Wait for listSecrets API to complete (component fetches on mount)
        cy.wait('@listSecrets');

        // Scroll to and wait for the create button to be visible
        cy.findByTestId('attach-new-secret-button').should('exist');
        cy.findByTestId('attach-new-secret-button').scrollIntoView();
        cy.findByTestId('attach-new-secret-button').should('be.visible');

        // Create a new secret
        createWorkspace.clickAttachNewSecret();
        secretsCreateModal.assertModalExists();
        secretsCreateModal.typeSecretName(secretName);
        secretsCreateModal.typeKey(0, key1);
        secretsCreateModal.typeValue(0, value1);

        secretsCreateModal.clickCreate();
        cy.wait('@createSecret');
        secretsCreateModal.assertModalNotExists();

        // Verify secret appears in table
        cy.findByTestId('secrets-table').should('be.visible');
        cy.findByTestId('secrets-table').should('contain', secretName);

        // Remove the secret
        secretsManagement.clickKebabMenu(secretName);
        secretsManagement.clickRemoveAction(secretName);

        // Confirm detach in modal
        secretsDetachModal.assertModalVisible();
        secretsDetachModal.assertContains(secretName);
        secretsDetachModal.clickConfirm();

        // Verify API call was made
        cy.wait('@deleteSecret');

        // Verify secret is removed from table or table disappears
        cy.findByTestId('secrets-table').should('not.exist');
      });

      it('should handle multiple secret creation and removal operations', () => {
        const secret1 = 'multi-secret-1';
        const secret2 = 'multi-secret-2';

        const mockSecret1Response = {
          name: secret1,
          type: V1SecretType.SecretTypeOpaque,
          immutable: false,
          contents: { key1: {} },
        };

        const mockSecret2Response = {
          name: secret2,
          type: V1SecretType.SecretTypeOpaque,
          immutable: false,
          contents: { key2: {} },
        };

        navigateToPropertiesStep();
        createWorkspace.expandSecretsSection();

        // Wait for listSecrets API to complete (component fetches on mount)
        cy.wait('@listSecrets');

        // Scroll to and wait for the create button to be visible
        cy.findByTestId('attach-new-secret-button').should('exist');
        cy.findByTestId('attach-new-secret-button').scrollIntoView();
        cy.findByTestId('attach-new-secret-button').should('be.visible');

        // Create first secret
        cy.interceptApi(
          'POST /api/:apiVersion/secrets/:namespace',
          { path: { apiVersion: NOTEBOOKS_API_VERSION, namespace: mockNamespace.name } },
          mockModArchResponse(mockSecret1Response),
        ).as('createSecret1');

        cy.intercept(
          'GET',
          `/api/${NOTEBOOKS_API_VERSION}/secrets/${mockNamespace.name}/${secret1}`,
          { data: mockSecret1Response },
        ).as('getSecret1');

        cy.intercept(
          'DELETE',
          `/api/${NOTEBOOKS_API_VERSION}/secrets/${mockNamespace.name}/${secret1}`,
          { statusCode: 200, body: { data: {} } },
        ).as('deleteSecret1');

        createWorkspace.clickAttachNewSecret();
        secretsCreateModal.typeSecretName(secret1);
        secretsCreateModal.typeKey(0, 'key1');
        secretsCreateModal.typeValue(0, 'value1');
        secretsCreateModal.clickCreate();
        cy.wait('@createSecret1');

        // Create second secret
        cy.interceptApi(
          'POST /api/:apiVersion/secrets/:namespace',
          { path: { apiVersion: NOTEBOOKS_API_VERSION, namespace: mockNamespace.name } },
          mockModArchResponse(mockSecret2Response),
        ).as('createSecret2');

        cy.intercept(
          'GET',
          `/api/${NOTEBOOKS_API_VERSION}/secrets/${mockNamespace.name}/${secret2}`,
          { data: mockSecret2Response },
        ).as('getSecret2');

        cy.intercept(
          'DELETE',
          `/api/${NOTEBOOKS_API_VERSION}/secrets/${mockNamespace.name}/${secret2}`,
          { statusCode: 200, body: { data: {} } },
        ).as('deleteSecret2');

        createWorkspace.clickAttachNewSecret();
        secretsCreateModal.typeSecretName(secret2);
        secretsCreateModal.typeKey(0, 'key2');
        secretsCreateModal.typeValue(0, 'value2');
        secretsCreateModal.clickCreate();
        cy.wait('@createSecret2');

        // Verify both secrets are in the table
        cy.findByTestId('secrets-table').should('be.visible');
        cy.findByTestId('secrets-table').should('contain', secret1);
        cy.findByTestId('secrets-table').should('contain', secret2);

        // Remove first secret
        secretsManagement.clickKebabMenu(secret1);
        secretsManagement.clickRemoveAction(secret1);

        // Confirm first detach
        secretsDetachModal.clickConfirm();
        cy.wait('@deleteSecret1');

        // Verify only secret2 remains
        cy.findByTestId('secrets-table').should('not.contain', secret1);
        cy.findByTestId('secrets-table').should('contain', secret2);

        // Remove second secret
        secretsManagement.clickKebabMenu(secret2);
        secretsManagement.clickRemoveAction(secret2);

        // Confirm second detach
        secretsDetachModal.clickConfirm();
        cy.wait('@deleteSecret2');

        // Verify table is gone (no secrets left)
        cy.findByTestId('secrets-table').should('not.exist');
      });
    });
  });

  describe('ListValues options', () => {
    const cpuImage: OptionsImageConfigValue = {
      id: 'jupyter_cpu',
      displayName: 'jupyter-scipy:v2.1.0',
      description: 'JupyterLab, CPU only',
      labels: [{ key: 'pythonVersion', value: '3.13' }],
      hidden: false,
      restrictions: { deny: false },
    };

    const cudaImage: OptionsImageConfigValue = {
      id: 'jupyter_cuda',
      displayName: 'jupyter-scipy:v2.1.0-cuda',
      description: 'JupyterLab with CUDA support',
      labels: [
        { key: 'pythonVersion', value: '3.13' },
        { key: 'cuda', value: '12.4' },
        { key: 'gpuRequired', value: 'true' },
      ],
      hidden: false,
      restrictions: { deny: false },
    };

    const smallCpuPod: OptionsPodConfigValue = {
      id: 'small_cpu',
      displayName: 'Small CPU',
      description: 'Pod with 0.5 CPU, 512 Mb RAM',
      labels: [
        { key: 'cpu', value: '500m' },
        { key: 'memory', value: '512Mi' },
      ],
      hidden: false,
      restrictions: { deny: false },
      podMetadata: { labels: {}, annotations: {} },
      statefulSetMetadata: { labels: {}, annotations: {} },
    };

    const bigGpuPod: OptionsPodConfigValue = {
      id: 'big_gpu',
      displayName: 'Big GPU',
      description: 'Pod with 4 CPU, 16 GB RAM, and 1 GPU',
      labels: [
        { key: 'cpu', value: '4000m' },
        { key: 'memory', value: '16Gi' },
        { key: 'gpu', value: '1' },
      ],
      hidden: false,
      restrictions: { deny: false },
      podMetadata: { labels: {}, annotations: {} },
      statefulSetMetadata: { labels: {}, annotations: {} },
    };

    it('should show all images and pod configs from listValues response', () => {
      const kind = buildMockWorkspaceKind({
        podTemplate: {
          ...mockWorkspaceKind.podTemplate,
          options: {
            imageConfig: { default: cpuImage.id, values: [cpuImage, cudaImage] },
            podConfig: { default: smallCpuPod.id, values: [smallCpuPod, bigGpuPod] },
          },
        },
      });

      cy.interceptApi(
        'GET /api/:apiVersion/workspacekinds',
        { path: { apiVersion: NOTEBOOKS_API_VERSION } },
        mockModArchResponse([kind]),
      ).as('getWorkspaceKindsListValues');
      interceptListValues(kind);

      createWorkspace.visit();
      cy.wait('@getWorkspaceKindsListValues');

      createWorkspace.selectKind(kind.name);
      createWorkspace.clickNext();

      createWorkspace.findImageCard(cpuImage.id).should('be.visible');
      createWorkspace.findImageCard(cudaImage.id).should('be.visible');

      createWorkspace.selectImage(cudaImage.id);
      createWorkspace.clickNext();

      createWorkspace.findPodConfigCard(smallCpuPod.id).should('be.visible');
      createWorkspace.findPodConfigCard(bigGpuPod.id).should('be.visible');
    });

    it('should not select a pod config default hidden by image context', () => {
      const hiddenSmallCpuPod: OptionsPodConfigValue = {
        ...smallCpuPod,
        hidden: true,
      };

      const kind = buildMockWorkspaceKind({
        podTemplate: {
          ...mockWorkspaceKind.podTemplate,
          options: {
            imageConfig: {
              default: cpuImage.id,
              values: [cpuImage, cudaImage],
            },
            podConfig: {
              default: smallCpuPod.id,
              values: [smallCpuPod, bigGpuPod],
            },
          },
        },
      });

      cy.interceptApi(
        'GET /api/:apiVersion/workspacekinds',
        { path: { apiVersion: NOTEBOOKS_API_VERSION } },
        mockModArchResponse([kind]),
      ).as('getWorkspaceKindsListValues');

      interceptListValues(kind, {
        podConfigsByImage: {
          [cudaImage.id]: [hiddenSmallCpuPod, bigGpuPod],
        },
      });

      createWorkspace.visit();
      cy.wait('@getWorkspaceKindsListValues');

      createWorkspace.selectKind(kind.name);
      createWorkspace.clickNext();

      createWorkspace.selectImage(cudaImage.id);
      createWorkspace.clickNext();

      createWorkspace.assertExtraFilterNotChecked('showHidden');
      createWorkspace.findPodConfigCard(smallCpuPod.id).should('not.exist');
      createWorkspace.findPodConfigCard(bigGpuPod.id).should('be.visible');

      // The contextually hidden default must not remain selected.
      createWorkspace.assertNextButtonDisabled();
    });

    it('should not loop when image context removes the default pod config', () => {
      const kind = buildMockWorkspaceKind({
        podTemplate: {
          ...mockWorkspaceKind.podTemplate,
          options: {
            imageConfig: {
              default: cpuImage.id,
              values: [cpuImage, cudaImage],
            },
            podConfig: {
              default: smallCpuPod.id,
              values: [smallCpuPod, bigGpuPod],
            },
          },
        },
      });

      cy.interceptApi(
        'GET /api/:apiVersion/workspacekinds',
        { path: { apiVersion: NOTEBOOKS_API_VERSION } },
        mockModArchResponse([kind]),
      ).as('getWorkspaceKindsListValues');

      interceptListValues(kind, {
        podConfigsByImage: {
          [cudaImage.id]: [bigGpuPod],
        },
      });

      createWorkspace.visit();
      cy.wait('@getWorkspaceKindsListValues');

      createWorkspace.selectKind(kind.name);
      createWorkspace.clickNext();

      createWorkspace.selectImage(cudaImage.id);
      createWorkspace.clickNext();

      createWorkspace.findPodConfigCard(smallCpuPod.id).should('not.exist');
      createWorkspace.findPodConfigCard(bigGpuPod.id).should('be.visible');
      createWorkspace.assertNextButtonDisabled();

      createWorkspace.selectPodConfig(bigGpuPod.id);
      createWorkspace.assertPodConfigSelected(bigGpuPod.id);
      createWorkspace.assertNextButtonEnabled();
    });

    it('should show only CPU pod configs when listValues returns no GPU options', () => {
      const kind = buildMockWorkspaceKind({
        podTemplate: {
          ...mockWorkspaceKind.podTemplate,
          options: {
            imageConfig: { default: cpuImage.id, values: [cpuImage] },
            podConfig: { default: smallCpuPod.id, values: [smallCpuPod] },
          },
        },
      });

      cy.interceptApi(
        'GET /api/:apiVersion/workspacekinds',
        { path: { apiVersion: NOTEBOOKS_API_VERSION } },
        mockModArchResponse([kind]),
      ).as('getWorkspaceKindsListValues');
      interceptListValues(kind);

      createWorkspace.visit();
      cy.wait('@getWorkspaceKindsListValues');

      createWorkspace.selectKind(kind.name);
      createWorkspace.clickNext();

      createWorkspace.selectImage(cpuImage.id);
      createWorkspace.clickNext();

      createWorkspace.findPodConfigCard(smallCpuPod.id).should('be.visible');
      createWorkspace.findPodConfigCard(bigGpuPod.id).should('not.exist');
    });

    it('should auto-select default image and pod config from listValues', () => {
      const kind = buildMockWorkspaceKind({
        podTemplate: {
          ...mockWorkspaceKind.podTemplate,
          options: {
            imageConfig: { default: cudaImage.id, values: [cpuImage, cudaImage] },
            podConfig: { default: bigGpuPod.id, values: [smallCpuPod, bigGpuPod] },
          },
        },
      });

      cy.interceptApi(
        'GET /api/:apiVersion/workspacekinds',
        { path: { apiVersion: NOTEBOOKS_API_VERSION } },
        mockModArchResponse([kind]),
      ).as('getWorkspaceKindsListValues');
      interceptListValues(kind);

      createWorkspace.visit();
      cy.wait('@getWorkspaceKindsListValues');

      createWorkspace.selectKind(kind.name);
      createWorkspace.clickNext();

      createWorkspace.assertImageSelected(cudaImage.id);

      createWorkspace.clickNext();

      createWorkspace.assertPodConfigSelected(bigGpuPod.id);
    });
  });

  describe('Redirect and hidden confirmation', () => {
    const navigateToImageStep = (): void => {
      navigateToCreateWorkspace();
      selectWorkspaceKind(mockWorkspaceKind.name);
    };

    const navigateToPodConfigStep = (): void => {
      navigateToImageStep();
      createWorkspace.selectImage('jupyterlab_scipy_210');
      createWorkspace.clickNext();
    };

    describe('Image redirect', () => {
      it('should show redirect modal when clicking Next with a redirected image', () => {
        navigateToImageStep();

        createWorkspace.checkExtraFilter('showRedirected');
        createWorkspace.selectImage('jupyterlab_scipy_180');
        createWorkspace.clickNext();

        redirectConfirmModal.assertModalVisible();
        redirectConfirmModal.assertApplyRedirectButtonExists();
      });

      it('should apply redirect and advance to pod config step', () => {
        navigateToImageStep();

        createWorkspace.checkExtraFilter('showRedirected');
        createWorkspace.selectImage('jupyterlab_scipy_180');
        createWorkspace.clickNext();

        redirectConfirmModal.clickApplyRedirect();

        redirectConfirmModal.assertModalNotExists();
        createWorkspace.assertProgressStepVisible(STEP_NAMES.POD_CONFIG);

        createWorkspace.clickPrevious();
        createWorkspace.assertImageSelected('jupyterlab_scipy_210');
      });

      it('should keep original selection and advance when clicking Continue', () => {
        navigateToImageStep();

        createWorkspace.checkExtraFilter('showRedirected');
        createWorkspace.selectImage('jupyterlab_scipy_180');
        createWorkspace.clickNext();

        redirectConfirmModal.clickContinue();

        redirectConfirmModal.assertModalNotExists();
        createWorkspace.assertProgressStepVisible(STEP_NAMES.POD_CONFIG);

        createWorkspace.clickPrevious();
        createWorkspace.assertImageSelected('jupyterlab_scipy_180');
      });

      it('should close modal and stay on image step when clicking Cancel', () => {
        navigateToImageStep();

        createWorkspace.checkExtraFilter('showRedirected');
        createWorkspace.selectImage('jupyterlab_scipy_180');
        createWorkspace.clickNext();

        redirectConfirmModal.clickCancel();

        redirectConfirmModal.assertModalNotExists();
        createWorkspace.assertProgressStepVisible(STEP_NAMES.IMAGE);
        createWorkspace.assertImageSelected('jupyterlab_scipy_180');
      });
    });

    describe('Image hidden only', () => {
      it('should show warning modal without Apply Redirect button', () => {
        navigateToImageStep();

        createWorkspace.checkExtraFilter('showHidden');
        createWorkspace.selectImage('jupyterlab_scipy_220_hidden');
        createWorkspace.clickNext();

        redirectConfirmModal.assertModalVisible();
        redirectConfirmModal.assertApplyRedirectButtonNotExists();
      });

      it('should advance when clicking Continue', () => {
        navigateToImageStep();

        createWorkspace.checkExtraFilter('showHidden');
        createWorkspace.selectImage('jupyterlab_scipy_220_hidden');
        createWorkspace.clickNext();

        redirectConfirmModal.clickContinue();

        redirectConfirmModal.assertModalNotExists();
        createWorkspace.assertProgressStepVisible(STEP_NAMES.POD_CONFIG);
      });
    });

    describe('Pod config redirect', () => {
      it('should show redirect modal when clicking Next with a redirected pod config', () => {
        navigateToPodConfigStep();

        createWorkspace.checkExtraFilter('showRedirected');
        createWorkspace.selectPodConfig('tiny_cpu');
        createWorkspace.clickNext();

        redirectConfirmModal.assertModalVisible();
        redirectConfirmModal.assertApplyRedirectButtonExists();
      });

      it('should apply redirect and advance to properties step', () => {
        navigateToPodConfigStep();

        createWorkspace.checkExtraFilter('showRedirected');
        createWorkspace.selectPodConfig('tiny_cpu');
        createWorkspace.clickNext();

        redirectConfirmModal.clickApplyRedirect();

        redirectConfirmModal.assertModalNotExists();
        createWorkspace.assertProgressStepVisible(STEP_NAMES.PROPERTIES);

        createWorkspace.clickPrevious();
        createWorkspace.assertPodConfigSelected('small_cpu');
      });

      it('should close modal and stay on pod config step when clicking Cancel', () => {
        navigateToPodConfigStep();

        createWorkspace.checkExtraFilter('showRedirected');
        createWorkspace.selectPodConfig('tiny_cpu');
        createWorkspace.clickNext();

        redirectConfirmModal.clickCancel();

        redirectConfirmModal.assertModalNotExists();
        createWorkspace.assertProgressStepVisible(STEP_NAMES.POD_CONFIG);
        createWorkspace.assertPodConfigSelected('tiny_cpu');
      });
    });

    describe('Pod config hidden only', () => {
      it('should show warning modal without Apply Redirect button', () => {
        navigateToPodConfigStep();

        createWorkspace.checkExtraFilter('showHidden');
        createWorkspace.selectPodConfig('large_cpu_hidden');
        createWorkspace.clickNext();

        redirectConfirmModal.assertModalVisible();
        redirectConfirmModal.assertApplyRedirectButtonNotExists();
      });

      it('should advance when clicking Continue', () => {
        navigateToPodConfigStep();

        createWorkspace.checkExtraFilter('showHidden');
        createWorkspace.selectPodConfig('large_cpu_hidden');
        createWorkspace.clickNext();

        redirectConfirmModal.clickContinue();

        redirectConfirmModal.assertModalNotExists();
        createWorkspace.assertProgressStepVisible(STEP_NAMES.PROPERTIES);
      });
    });
  });
});
