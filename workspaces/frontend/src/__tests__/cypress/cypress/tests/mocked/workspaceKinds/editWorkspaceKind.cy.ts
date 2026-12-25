/* eslint-disable camelcase */
import { mockModArchResponse } from 'mod-arch-core';
import { editWorkspaceKind } from '~/__tests__/cypress/cypress/pages/workspaceKinds/editWorkspaceKind';
import { workspaceKinds } from '~/__tests__/cypress/cypress/pages/workspaceKinds/workspaceKinds';
import { NOTEBOOKS_API_VERSION } from '~/__tests__/cypress/cypress/support/commands/api';
import {
  buildMockListValuesData,
  buildMockNamespace,
  buildMockPVCCreate,
  buildMockStorageClass,
  buildMockWorkspaceKind,
  buildMockWorkspaceKindUpdate,
} from '~/shared/mock/mockBuilder';
import {
  FieldErrorType,
  type OptionsPodTemplateOptions,
  type WorkspacekindsWorkspaceKindListItem,
  type WorkspacekindsWorkspaceKindUpdate,
} from '~/generated/data-contracts';

const DEFAULT_NAMESPACE = 'default';
const TEST_WORKSPACE_KIND_NAME = 'test-workspace-kind';

type EditWorkspaceKindSetup = {
  mockWorkspaceKind: WorkspacekindsWorkspaceKindListItem;
  mockNamespace: ReturnType<typeof buildMockNamespace>;
  workspaceKindOptions: OptionsPodTemplateOptions;
};

const setupEditWorkspaceKind = (
  workspaceKindOverrides?: Partial<Parameters<typeof buildMockWorkspaceKind>[0]>,
): EditWorkspaceKindSetup => {
  const mockNamespace = buildMockNamespace({ name: DEFAULT_NAMESPACE });
  const mockWorkspaceKind = buildMockWorkspaceKind({
    name: TEST_WORKSPACE_KIND_NAME,
    displayName: 'Test Workspace Kind',
    description: 'A test workspace kind for editing',
    deprecated: false,
    hidden: false,
    ...workspaceKindOverrides,
  });
  const workspaceKindOptions = buildMockListValuesData();

  cy.interceptApi(
    'GET /api/:apiVersion/namespaces',
    { path: { apiVersion: NOTEBOOKS_API_VERSION } },
    mockModArchResponse([mockNamespace]),
  ).as('getNamespaces');

  cy.interceptApi(
    'GET /api/:apiVersion/workspacekinds/:kind',
    { path: { apiVersion: NOTEBOOKS_API_VERSION, kind: mockWorkspaceKind.name } },
    mockModArchResponse(buildMockWorkspaceKindUpdate(mockWorkspaceKind, workspaceKindOptions)),
  ).as('getWorkspaceKind');

  cy.interceptApi(
    'GET /api/:apiVersion/workspacekinds',
    { path: { apiVersion: NOTEBOOKS_API_VERSION } },
    mockModArchResponse([mockWorkspaceKind]),
  ).as('getWorkspaceKinds');

  cy.interceptApi(
    'GET /api/:apiVersion/workspaces/:namespace',
    { path: { apiVersion: NOTEBOOKS_API_VERSION, namespace: mockNamespace.name } },
    mockModArchResponse([]),
  ).as('getWorkspaces');

  cy.interceptApi(
    'GET /api/:apiVersion/workspaces',
    { path: { apiVersion: NOTEBOOKS_API_VERSION } },
    mockModArchResponse([]),
  ).as('getAllWorkspaces');

  cy.interceptApi(
    'GET /api/:apiVersion/persistentvolumeclaims/:namespace',
    { path: { apiVersion: NOTEBOOKS_API_VERSION, namespace: mockNamespace.name } },
    mockModArchResponse([]),
  ).as('listPVCs');

  cy.interceptApi(
    'GET /api/:apiVersion/storageclasses',
    { path: { apiVersion: NOTEBOOKS_API_VERSION } },
    {
      data: [
        buildMockStorageClass({
          name: 'standard',
          displayName: 'Standard',
          description: 'Default storage class',
          canUse: true,
        }),
      ],
    },
  ).as('listStorageClasses');

  cy.interceptApi(
    'POST /api/:apiVersion/persistentvolumeclaims/:namespace',
    { path: { apiVersion: NOTEBOOKS_API_VERSION, namespace: mockNamespace.name } },
    mockModArchResponse(buildMockPVCCreate()),
  ).as('createPvc');

  cy.interceptApi(
    'DELETE /api/:apiVersion/persistentvolumeclaims/:namespace/:pvcName',
    { path: { apiVersion: NOTEBOOKS_API_VERSION, namespace: mockNamespace.name, pvcName: '*' } },
    undefined,
  ).as('deletePvc');

  return {
    mockWorkspaceKind,
    mockNamespace,
    workspaceKindOptions,
  };
};

const visitEditWorkspaceKind = (kind: string) => {
  editWorkspaceKind.visit(kind);
  cy.wait('@getWorkspaceKind');
};

// Deny the workspacekinds list request that the admin-route guard relies on. The individual
// workspacekind GET is still stubbed (and aliased) so the test can assert the guard prevents it
// from firing; it is registered before the 403 list intercept, so the denied list response wins.
const setupForbiddenEditWorkspaceKind = () => {
  const mockNamespace = buildMockNamespace({ name: DEFAULT_NAMESPACE });
  const mockWorkspaceKind = buildMockWorkspaceKind({ name: TEST_WORKSPACE_KIND_NAME });

  cy.interceptApi(
    'GET /api/:apiVersion/namespaces',
    { path: { apiVersion: NOTEBOOKS_API_VERSION } },
    mockModArchResponse([mockNamespace]),
  ).as('getNamespaces');

  cy.interceptApi(
    'GET /api/:apiVersion/workspacekinds/:kind',
    { path: { apiVersion: NOTEBOOKS_API_VERSION, kind: mockWorkspaceKind.name } },
    mockModArchResponse(buildMockWorkspaceKindUpdate(mockWorkspaceKind)),
  ).as('getWorkspaceKind');

  cy.interceptApi(
    'GET /api/:apiVersion/workspacekinds',
    { path: { apiVersion: NOTEBOOKS_API_VERSION } },
    { error: { code: '403', message: 'Forbidden' } },
  ).as('getWorkspaceKindsForbidden');

  return { mockWorkspaceKind };
};

describe('Edit workspace kind', () => {
  describe('Basic', () => {
    it('should display the edit workspace kind page with correct title', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.verifyPageURL(mockWorkspaceKind.name);
      editWorkspaceKind.findPageTitle();
    });

    it('should display form properties section', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.assertFormPropertiesVisible();
    });

    it('should display all expandable sections', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.assertPropertiesSectionVisible();
      editWorkspaceKind.assertImageConfigSectionVisible();
      editWorkspaceKind.assertPodConfigSectionVisible();
      editWorkspaceKind.assertPodTemplateSectionVisible();
    });

    it('should have submit button disabled in edit mode when no changes are made', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.assertSubmitButtonDisabled(true);
      editWorkspaceKind.assertSubmitButtonText('Save');
    });

    it('should navigate back to workspace kinds on cancel', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.clickCancel();

      workspaceKinds.verifyPageURL();
      cy.wait('@getWorkspaceKinds');
    });
  });

  describe('Properties section', () => {
    it('should display workspace kind properties when properties section is expanded', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.expandPropertiesSection();

      editWorkspaceKind.assertWorkspaceKindName(mockWorkspaceKind.displayName);
      editWorkspaceKind.assertDescription(mockWorkspaceKind.description);
      editWorkspaceKind.assertIconUrl(mockWorkspaceKind.icon.url);
      editWorkspaceKind.assertLogoUrl(mockWorkspaceKind.logo.url);
    });

    it('should toggle properties section expansion', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.assertPropertiesSectionExpanded(false);

      editWorkspaceKind.expandPropertiesSection();
      editWorkspaceKind.assertPropertiesSectionExpanded(true);
      editWorkspaceKind.assertWorkspaceKindNameInputVisible();

      editWorkspaceKind.collapsePropertiesSection();
      editWorkspaceKind.assertPropertiesSectionExpanded(false);
    });

    it('should display hidden switch in edit mode', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind({ hidden: false });

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.expandPropertiesSection();

      editWorkspaceKind.assertHiddenSwitchExists();
      editWorkspaceKind.assertHiddenChecked(false);
    });

    it('should display deprecated switch in edit mode', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind({ deprecated: false });

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.expandPropertiesSection();

      editWorkspaceKind.assertDeprecatedSwitchExists();
      editWorkspaceKind.assertDeprecatedChecked(false);
    });

    it('should display hidden workspace kind with checked switch', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind({ hidden: true });

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.expandPropertiesSection();

      editWorkspaceKind.assertHiddenChecked(true);
    });

    it('should display deprecated workspace kind with checked switch and deprecation message', () => {
      const deprecationMessage = 'This workspace kind is deprecated';
      const { mockWorkspaceKind } = setupEditWorkspaceKind({
        deprecated: true,
        deprecationMessage,
      });

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.expandPropertiesSection();

      editWorkspaceKind.assertDeprecatedChecked(true);
      editWorkspaceKind.assertDeprecationMessageVisible(true);
      editWorkspaceKind.assertDeprecationMessage(deprecationMessage);
    });

    it('should show deprecation message input when deprecated switch is toggled on', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind({ deprecated: false });

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.expandPropertiesSection();

      editWorkspaceKind.assertDeprecatedChecked(false);
      editWorkspaceKind.assertDeprecationMessageVisible(false);

      editWorkspaceKind.toggleDeprecated();

      editWorkspaceKind.assertDeprecationMessageVisible(true);
    });

    it('should hide deprecation message input when deprecated switch is toggled off', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind({
        deprecated: true,
        deprecationMessage: 'This is deprecated',
      });

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.expandPropertiesSection();

      editWorkspaceKind.assertDeprecatedChecked(true);
      editWorkspaceKind.assertDeprecationMessageVisible(true);

      editWorkspaceKind.toggleDeprecated();

      editWorkspaceKind.assertDeprecationMessageVisible(false);
    });
  });

  describe('Workspace images section', () => {
    it('should expand workspace images section', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.assertImageConfigSectionExpanded(false);

      editWorkspaceKind.expandImageConfigSection();

      editWorkspaceKind.assertImageConfigSectionExpanded(true);
    });

    it('should display images table when workspace kind has images', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.expandImageConfigSection();

      editWorkspaceKind.assertImagesTableVisible();
    });

    it('should display all images from workspace kind', () => {
      const { mockWorkspaceKind, workspaceKindOptions } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.expandImageConfigSection();

      const imageCount = workspaceKindOptions.imageConfig.values!.length;
      editWorkspaceKind.assertImageCount(imageCount);
    });

    it('should display Add Image button when images exist', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.expandImageConfigSection();

      editWorkspaceKind.assertAddImageButtonVisible();
    });

    it('should open add image modal when clicking Add Image button', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.expandImageConfigSection();

      editWorkspaceKind.clickAddImageButton();

      editWorkspaceKind.assertImageModalVisible(true);
      editWorkspaceKind.assertImageModalTitle('Add Image');
    });

    it('should close modal when clicking cancel', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.expandImageConfigSection();
      editWorkspaceKind.clickAddImageButton();

      editWorkspaceKind.assertImageModalVisible(true);

      editWorkspaceKind.cancelImageModal();

      editWorkspaceKind.assertImageModalVisible(false);
    });

    it('should fill image form fields', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.expandImageConfigSection();
      editWorkspaceKind.clickAddImageButton();

      const imageId = 'test-image-id';
      const displayName = 'Test Image';
      const description = 'Test image description';
      const imageUrl = 'quay.io/test/image:latest';

      editWorkspaceKind.typeImageId(imageId);
      editWorkspaceKind.typeImageDisplayName(displayName);
      editWorkspaceKind.typeImageDescription(description);
      editWorkspaceKind.typeImageUrl(imageUrl);

      editWorkspaceKind.assertImageId(imageId);
      editWorkspaceKind.assertImageDisplayName(displayName);
      editWorkspaceKind.assertImageDescription(description);
      editWorkspaceKind.assertImageUrl(imageUrl);
    });

    it('should add new image to the table after submitting form', () => {
      const { mockWorkspaceKind, workspaceKindOptions } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.expandImageConfigSection();

      const initialImageCount = workspaceKindOptions.imageConfig.values!.length;
      editWorkspaceKind.assertImageCount(initialImageCount);

      editWorkspaceKind.clickAddImageButton();

      const newImageDisplayName = 'New Test Image';
      editWorkspaceKind.typeImageId('new-test-image');
      editWorkspaceKind.typeImageDisplayName(newImageDisplayName);
      editWorkspaceKind.typeImageDescription('A new test image');
      editWorkspaceKind.typeImageUrl('quay.io/test/new-image:v1.0.0');

      // A new image starts with no ports; add one so the Save button is enabled.
      editWorkspaceKind.clickAddPortButton();
      editWorkspaceKind.selectPortId(0, 'http');
      editWorkspaceKind.typePortNumber(0, '8888');

      editWorkspaceKind.submitImageModal();

      editWorkspaceKind.assertImageModalVisible(false);
      editWorkspaceKind.assertImageCount(initialImageCount + 1);
      editWorkspaceKind.assertImageInTable(newImageDisplayName);
    });

    it('should display all required fields in add image form', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.expandImageConfigSection();
      editWorkspaceKind.clickAddImageButton();

      editWorkspaceKind.assertImageIdInputVisible();
      editWorkspaceKind.assertImageDisplayNameInputVisible();
      editWorkspaceKind.assertImageDescriptionInputVisible();
      editWorkspaceKind.assertImageUrlInputVisible();
    });

    it('should open remove modal when clicking remove from actions menu', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.expandImageConfigSection();

      editWorkspaceKind.clickImageTableRowKebab(0);
      editWorkspaceKind.clickRemoveImage();

      editWorkspaceKind.assertRemoveImageModalVisible(true);
    });

    it('should cancel image removal when clicking cancel in remove modal', () => {
      const { mockWorkspaceKind, workspaceKindOptions } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.expandImageConfigSection();

      const initialImageCount = workspaceKindOptions.imageConfig.values!.length;

      editWorkspaceKind.clickImageTableRowKebab(0);
      editWorkspaceKind.clickRemoveImage();
      editWorkspaceKind.assertRemoveImageModalVisible(true);

      editWorkspaceKind.cancelRemoveImage();

      editWorkspaceKind.assertRemoveImageModalVisible(false);
      editWorkspaceKind.assertImageCount(initialImageCount);
    });

    it('should remove image from table when confirming removal', () => {
      const { mockWorkspaceKind, workspaceKindOptions } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.expandImageConfigSection();

      const initialImageCount = workspaceKindOptions.imageConfig.values!.length;
      const imageToRemove = workspaceKindOptions.imageConfig.values![0];

      editWorkspaceKind.assertImageInTable(imageToRemove.displayName);

      editWorkspaceKind.clickImageTableRowKebab(0);
      editWorkspaceKind.clickRemoveImage();
      editWorkspaceKind.confirmRemoveImage();

      editWorkspaceKind.assertRemoveImageModalVisible(false);
      editWorkspaceKind.assertImageCount(initialImageCount - 1);
      editWorkspaceKind.assertImageNotInTable(imageToRemove.displayName);
    });

    it('should open edit modal when clicking edit from actions menu', () => {
      const { mockWorkspaceKind, workspaceKindOptions } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.expandImageConfigSection();

      const imageToEdit = workspaceKindOptions.imageConfig.values![0];

      editWorkspaceKind.clickImageTableRowKebab(0);
      editWorkspaceKind.clickEditImage();

      editWorkspaceKind.assertImageModalVisible(true);
      editWorkspaceKind.assertImageModalTitle('Edit Image');
      editWorkspaceKind.assertImageId(imageToEdit.id);
      editWorkspaceKind.assertImageDisplayName(imageToEdit.displayName);
    });
  });

  describe('Pod configurations section', () => {
    it('should expand pod configurations section', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.assertPodConfigSectionExpanded(false);

      editWorkspaceKind.expandPodConfigSection();

      editWorkspaceKind.assertPodConfigSectionExpanded(true);
    });

    it('should display pod configurations table when workspace kind has configs', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.expandPodConfigSection();

      editWorkspaceKind.assertPodConfigsTableVisible();
    });

    it('should display all pod configurations from workspace kind', () => {
      const { mockWorkspaceKind, workspaceKindOptions } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.expandPodConfigSection();

      const podConfigCount = workspaceKindOptions.podConfig.values!.length;
      editWorkspaceKind.assertPodConfigCount(podConfigCount);
    });

    it('should display Add Config button when configs exist', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.expandPodConfigSection();

      editWorkspaceKind.assertAddConfigButtonVisible();
    });

    it('should open add pod config modal when clicking Add Config button', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.expandPodConfigSection();

      editWorkspaceKind.clickAddConfigButton();

      editWorkspaceKind.assertPodConfigModalVisible(true);
      editWorkspaceKind.assertPodConfigModalTitle('Create A Pod Configuration');
    });

    it('should close modal when clicking cancel', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.expandPodConfigSection();
      editWorkspaceKind.clickAddConfigButton();

      editWorkspaceKind.assertPodConfigModalVisible(true);

      editWorkspaceKind.cancelPodConfigModal();

      editWorkspaceKind.assertPodConfigModalVisible(false);
    });

    it('should fill pod config form fields', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.expandPodConfigSection();
      editWorkspaceKind.clickAddConfigButton();

      const configId = 'test-pod-config-id';
      const displayName = 'Test Pod Config';
      const description = 'Test pod configuration description';

      editWorkspaceKind.typePodConfigId(configId);
      editWorkspaceKind.typePodConfigDisplayName(displayName);
      editWorkspaceKind.typePodConfigDescription(description);

      editWorkspaceKind.assertPodConfigId(configId);
      editWorkspaceKind.assertPodConfigDisplayName(displayName);
      editWorkspaceKind.assertPodConfigDescription(description);
    });

    it('should add new pod config to the table after submitting form', () => {
      const { mockWorkspaceKind, workspaceKindOptions } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.expandPodConfigSection();

      const initialPodConfigCount = workspaceKindOptions.podConfig.values!.length;
      editWorkspaceKind.assertPodConfigCount(initialPodConfigCount);

      editWorkspaceKind.clickAddConfigButton();

      const newPodConfigDisplayName = 'New Test Pod Config';
      editWorkspaceKind.typePodConfigId('new-test-pod-config');
      editWorkspaceKind.typePodConfigDisplayName(newPodConfigDisplayName);
      editWorkspaceKind.typePodConfigDescription('A new test pod configuration');

      editWorkspaceKind.submitPodConfigModal();

      editWorkspaceKind.assertPodConfigModalVisible(false);
      editWorkspaceKind.assertPodConfigCount(initialPodConfigCount + 1);
      editWorkspaceKind.assertPodConfigInTable(newPodConfigDisplayName);
    });

    it('should display all required fields in add pod config form', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.expandPodConfigSection();
      editWorkspaceKind.clickAddConfigButton();

      editWorkspaceKind.assertPodConfigIdInputVisible();
      editWorkspaceKind.assertPodConfigDisplayNameInputVisible();
      editWorkspaceKind.assertPodConfigDescriptionInputVisible();
    });

    it('should open remove modal when clicking remove from actions menu', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.expandPodConfigSection();

      editWorkspaceKind.clickPodConfigTableRowKebab(0);
      editWorkspaceKind.clickRemovePodConfig();

      editWorkspaceKind.assertRemovePodConfigModalVisible(true);
    });

    it('should cancel pod config removal when clicking cancel in remove modal', () => {
      const { mockWorkspaceKind, workspaceKindOptions } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.expandPodConfigSection();

      const initialPodConfigCount = workspaceKindOptions.podConfig.values!.length;

      editWorkspaceKind.clickPodConfigTableRowKebab(0);
      editWorkspaceKind.clickRemovePodConfig();
      editWorkspaceKind.assertRemovePodConfigModalVisible(true);

      editWorkspaceKind.cancelRemovePodConfig();

      editWorkspaceKind.assertRemovePodConfigModalVisible(false);
      editWorkspaceKind.assertPodConfigCount(initialPodConfigCount);
    });

    it('should remove pod config from table when confirming removal', () => {
      const { mockWorkspaceKind, workspaceKindOptions } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.expandPodConfigSection();

      const initialPodConfigCount = workspaceKindOptions.podConfig.values!.length;
      const podConfigToRemove = workspaceKindOptions.podConfig.values![0];

      editWorkspaceKind.assertPodConfigInTable(podConfigToRemove.displayName);

      editWorkspaceKind.clickPodConfigTableRowKebab(0);
      editWorkspaceKind.clickRemovePodConfig();
      editWorkspaceKind.confirmRemovePodConfig();

      editWorkspaceKind.assertRemovePodConfigModalVisible(false);
      editWorkspaceKind.assertPodConfigCount(initialPodConfigCount - 1);
      editWorkspaceKind.assertPodConfigNotInTable(podConfigToRemove.displayName);
    });

    it('should open edit modal when clicking edit from actions menu', () => {
      const { mockWorkspaceKind, workspaceKindOptions } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.expandPodConfigSection();

      const podConfigToEdit = workspaceKindOptions.podConfig.values![0];

      editWorkspaceKind.clickPodConfigTableRowKebab(0);
      editWorkspaceKind.clickEditPodConfig();

      editWorkspaceKind.assertPodConfigModalVisible(true);
      editWorkspaceKind.assertPodConfigModalTitle('Edit Pod Configuration');
      editWorkspaceKind.assertPodConfigId(podConfigToEdit.id);
      editWorkspaceKind.assertPodConfigDisplayName(podConfigToEdit.displayName);
    });

    describe('Pod configuration redirects', () => {
      it('should configure, validate, and persist pod configuration redirect through Form, YAML, and save', () => {
        const { mockWorkspaceKind } = setupEditWorkspaceKind();

        cy.interceptApi(
          'PUT /api/:apiVersion/workspacekinds/:kind',
          { path: { apiVersion: NOTEBOOKS_API_VERSION, kind: mockWorkspaceKind.name } },
          mockModArchResponse(buildMockWorkspaceKindUpdate(mockWorkspaceKind)),
        ).as('updateWorkspaceKind');

        visitEditWorkspaceKind(mockWorkspaceKind.name);

        editWorkspaceKind.expandPodConfigSection();

        // small_cpu is at index 1 and has no redirect configured initially
        editWorkspaceKind.clickPodConfigTableRowKebab(1);
        editWorkspaceKind.clickEditPodConfig();
        editWorkspaceKind.assertPodConfigModalVisible(true);

        // Expand Redirect section
        editWorkspaceKind.expandPodConfigRedirectSection();

        // 1. Select target first to reveal message inputs
        editWorkspaceKind.selectPodConfigRedirectTo('medium_cpu');

        // 2. Validate 1-character message: shows error and disables Save button
        editWorkspaceKind.typePodConfigRedirectMessage('x');
        editWorkspaceKind.assertPodConfigRedirectMessageErrorVisible(true);
        editWorkspaceKind.assertPodConfigSaveEnabled(false);

        // 3. Enter valid message and submit modal
        const messageText = 'Use medium CPU configuration instead';
        editWorkspaceKind.typePodConfigRedirectMessage(messageText);
        editWorkspaceKind.assertPodConfigRedirectMessageErrorVisible(false);
        editWorkspaceKind.assertPodConfigSaveEnabled(true);
        editWorkspaceKind.submitPodConfigModal();
        editWorkspaceKind.assertPodConfigModalVisible(false);

        // 4. Form -> YAML tab switch preserves redirect
        editWorkspaceKind.clickYamlTab();
        editWorkspaceKind.assertYamlEditorVisible();

        // 5. YAML -> Form tab switch preserves redirect
        editWorkspaceKind.clickFormTab();
        editWorkspaceKind.expandPodConfigSection();
        editWorkspaceKind.clickPodConfigTableRowKebab(1);
        editWorkspaceKind.clickEditPodConfig();
        editWorkspaceKind.assertPodConfigModalVisible(true);
        editWorkspaceKind.expandPodConfigRedirectSection();
        editWorkspaceKind.findPodConfigRedirectToSelect().should('have.value', 'medium_cpu');
        editWorkspaceKind.assertPodConfigRedirectMessage(messageText);

        // 6. Changing redirect target and message level preserves message text
        editWorkspaceKind.selectPodConfigRedirectTo('large_cpu');
        editWorkspaceKind.selectPodConfigRedirectMsgLvl('Warning');
        editWorkspaceKind.assertPodConfigRedirectMessage(messageText);
        editWorkspaceKind.submitPodConfigModal();
        editWorkspaceKind.assertPodConfigModalVisible(false);

        // 7. Save main form and assert on PUT request payload
        editWorkspaceKind.clickSubmit();
        cy.wait('@updateWorkspaceKind').then((interception) => {
          expect(interception.request.method).to.equal('PUT');
          const podConfigValues =
            interception.request.body.data.podTemplate.options.podConfig.values;
          const smallCpu = podConfigValues.find((v: { id: string }) => v.id === 'small_cpu');
          expect(smallCpu.redirect).to.deep.equal({
            to: 'large_cpu',
            message: {
              level: 'Warning',
              text: messageText,
            },
          });
        });
      });

      it('should remove an existing pod configuration redirect and save', () => {
        const { mockWorkspaceKind } = setupEditWorkspaceKind();

        cy.interceptApi(
          'PUT /api/:apiVersion/workspacekinds/:kind',
          { path: { apiVersion: NOTEBOOKS_API_VERSION, kind: mockWorkspaceKind.name } },
          mockModArchResponse(buildMockWorkspaceKindUpdate(mockWorkspaceKind)),
        ).as('updateWorkspaceKind');

        visitEditWorkspaceKind(mockWorkspaceKind.name);

        editWorkspaceKind.expandPodConfigSection();

        // tiny_cpu is at index 0 and has an existing redirect to small_cpu
        editWorkspaceKind.clickPodConfigTableRowKebab(0);
        editWorkspaceKind.clickEditPodConfig();
        editWorkspaceKind.assertPodConfigModalVisible(true);

        editWorkspaceKind.expandPodConfigRedirectSection();
        editWorkspaceKind.findPodConfigRedirectToSelect().should('have.value', 'small_cpu');

        // Remove redirect by selecting empty option (No redirect)
        editWorkspaceKind.selectPodConfigRedirectTo('');
        editWorkspaceKind.submitPodConfigModal();
        editWorkspaceKind.assertPodConfigModalVisible(false);

        // Save main form and assert PUT payload has redirect omitted
        editWorkspaceKind.clickSubmit();
        cy.wait('@updateWorkspaceKind').then((interception) => {
          expect(interception.request.method).to.equal('PUT');
          const podConfigValues =
            interception.request.body.data.podTemplate.options.podConfig.values;
          const tinyCpu = podConfigValues.find((v: { id: string }) => v.id === 'tiny_cpu');
          expect(tinyCpu.redirect).to.equal(undefined);
        });
      });
    });

    describe('Node selector in pod config modal', () => {
      it('should display node selector section in add pod config modal', () => {
        const { mockWorkspaceKind } = setupEditWorkspaceKind();

        visitEditWorkspaceKind(mockWorkspaceKind.name);

        editWorkspaceKind.expandPodConfigSection();
        editWorkspaceKind.clickAddConfigButton();

        editWorkspaceKind.assertPodConfigModalVisible(true);
        editWorkspaceKind.findNodeSelectorSection().should('exist');
      });

      it('should add a node selector', () => {
        const { mockWorkspaceKind } = setupEditWorkspaceKind();

        visitEditWorkspaceKind(mockWorkspaceKind.name);

        editWorkspaceKind.expandPodConfigSection();
        editWorkspaceKind.clickAddConfigButton();
        editWorkspaceKind.expandNodeSelectorSection();

        editWorkspaceKind.clickAddNodeSelector();
        editWorkspaceKind.typeNodeSelectorKey(0, 'kubernetes.io/os');
        editWorkspaceKind.typeNodeSelectorValue(0, 'linux');

        editWorkspaceKind.assertNodeSelectorCount(1);
        editWorkspaceKind.assertNodeSelectorKey(0, 'kubernetes.io/os');
        editWorkspaceKind.assertNodeSelectorValue(0, 'linux');
      });

      it('should delete a node selector', () => {
        const { mockWorkspaceKind } = setupEditWorkspaceKind();

        visitEditWorkspaceKind(mockWorkspaceKind.name);

        editWorkspaceKind.expandPodConfigSection();
        editWorkspaceKind.clickAddConfigButton();
        editWorkspaceKind.expandNodeSelectorSection();

        editWorkspaceKind.clickAddNodeSelector();
        editWorkspaceKind.typeNodeSelectorKey(0, 'kubernetes.io/os');
        editWorkspaceKind.typeNodeSelectorValue(0, 'linux');

        editWorkspaceKind.assertNodeSelectorCount(1);

        editWorkspaceKind.clickDeleteNodeSelector(0);

        editWorkspaceKind.assertNodeSelectorCount(0);
      });

      it('should add multiple node selectors', () => {
        const { mockWorkspaceKind } = setupEditWorkspaceKind();

        visitEditWorkspaceKind(mockWorkspaceKind.name);

        editWorkspaceKind.expandPodConfigSection();
        editWorkspaceKind.clickAddConfigButton();
        editWorkspaceKind.expandNodeSelectorSection();

        editWorkspaceKind.clickAddNodeSelector();
        editWorkspaceKind.typeNodeSelectorKey(0, 'kubernetes.io/os');
        editWorkspaceKind.typeNodeSelectorValue(0, 'linux');

        editWorkspaceKind.clickAddNodeSelector();
        editWorkspaceKind.typeNodeSelectorKey(1, 'gpu-type');
        editWorkspaceKind.typeNodeSelectorValue(1, 'nvidia');

        editWorkspaceKind.assertNodeSelectorCount(2);
        editWorkspaceKind.assertNodeSelectorKey(0, 'kubernetes.io/os');
        editWorkspaceKind.assertNodeSelectorValue(0, 'linux');
        editWorkspaceKind.assertNodeSelectorKey(1, 'gpu-type');
        editWorkspaceKind.assertNodeSelectorValue(1, 'nvidia');
      });

      it('should submit pod config with node selectors and verify in table', () => {
        const { mockWorkspaceKind, workspaceKindOptions } = setupEditWorkspaceKind();

        visitEditWorkspaceKind(mockWorkspaceKind.name);

        editWorkspaceKind.expandPodConfigSection();

        const initialPodConfigCount = workspaceKindOptions.podConfig.values!.length;

        editWorkspaceKind.clickAddConfigButton();
        editWorkspaceKind.typePodConfigId('ns-test-config');
        editWorkspaceKind.typePodConfigDisplayName('NS Test Config');
        editWorkspaceKind.typePodConfigDescription('Config with node selectors');

        editWorkspaceKind.expandNodeSelectorSection();
        editWorkspaceKind.clickAddNodeSelector();
        editWorkspaceKind.typeNodeSelectorKey(0, 'kubernetes.io/os');
        editWorkspaceKind.typeNodeSelectorValue(0, 'linux');

        editWorkspaceKind.submitPodConfigModal();

        editWorkspaceKind.assertPodConfigModalVisible(false);
        editWorkspaceKind.assertPodConfigCount(initialPodConfigCount + 1);
        editWorkspaceKind.assertPodConfigInTable('NS Test Config');
      });

      describe('Tolerations in expanded pod config row', () => {
        it('should open toleration modal when clicking Add Toleration', () => {
          const { mockWorkspaceKind } = setupEditWorkspaceKind();

          visitEditWorkspaceKind(mockWorkspaceKind.name);

          editWorkspaceKind.expandPodConfigSection();
          editWorkspaceKind.expandPodConfigRow(0);

          editWorkspaceKind.assertTolerationModalVisible(false);

          editWorkspaceKind.clickAddToleration(0);

          editWorkspaceKind.assertTolerationModalVisible(true);
          editWorkspaceKind.findTolerationKeyInput().should('be.visible');
          editWorkspaceKind.findTolerationValueInput().should('be.visible');
          editWorkspaceKind.findTolerationOperatorSelect().should('be.visible');
          editWorkspaceKind.findTolerationEffectSelect().should('be.visible');
        });

        it('should render a new toleration in the table after adding one', () => {
          const { mockWorkspaceKind } = setupEditWorkspaceKind();

          visitEditWorkspaceKind(mockWorkspaceKind.name);

          editWorkspaceKind.expandPodConfigSection();
          editWorkspaceKind.expandPodConfigRow(0);

          editWorkspaceKind.assertTolerationRowCount(0);

          editWorkspaceKind.clickAddToleration(0);

          editWorkspaceKind.selectTolerationOperator('Equal');
          editWorkspaceKind.selectTolerationEffect('NoSchedule');
          editWorkspaceKind.typeTolerationKey('gpu');
          editWorkspaceKind.typeTolerationValue('true');
          editWorkspaceKind.submitTolerationModal();

          editWorkspaceKind.assertTolerationModalVisible(false);
          editWorkspaceKind.assertTolerationRowCount(1);
          editWorkspaceKind.assertTolerationKeyCell(0, 'gpu');
          editWorkspaceKind.assertTolerationValueCell(0, 'true');
          editWorkspaceKind.assertTolerationOperatorCell(0, 'Equal');
          editWorkspaceKind.assertTolerationEffectCell(0, 'NoSchedule');
          editWorkspaceKind.assertTolerationSecondsCell(0, 'Forever');
        });

        it('should show toleration seconds only when effect is NoExecute', () => {
          const { mockWorkspaceKind } = setupEditWorkspaceKind();

          visitEditWorkspaceKind(mockWorkspaceKind.name);

          editWorkspaceKind.expandPodConfigSection();
          editWorkspaceKind.expandPodConfigRow(0);

          editWorkspaceKind.clickAddToleration(0);

          editWorkspaceKind.assertTolerationSecondsEnabled(false);

          editWorkspaceKind.selectTolerationEffect('NoSchedule');
          editWorkspaceKind.assertTolerationSecondsEnabled(false);

          editWorkspaceKind.selectTolerationEffect('PreferNoSchedule');
          editWorkspaceKind.assertTolerationSecondsEnabled(false);

          editWorkspaceKind.selectTolerationEffect('NoExecute');
          editWorkspaceKind.assertTolerationSecondsEnabled(true);
          editWorkspaceKind.findTolerationSecondsForever().should('be.checked');

          editWorkspaceKind.selectTolerationEffect('None');
          editWorkspaceKind.assertTolerationSecondsEnabled(false);
        });
      });
    });

    describe('Pod lifecycle section', () => {
      it('should expand pod lifecycle section', () => {
        const { mockWorkspaceKind } = setupEditWorkspaceKind();

        visitEditWorkspaceKind(mockWorkspaceKind.name);

        editWorkspaceKind.assertPodTemplateSectionExpanded(false);

        editWorkspaceKind.expandPodTemplateSection();

        editWorkspaceKind.assertPodTemplateSectionExpanded(true);
      });

      it('should display pod metadata section when expanded', () => {
        const { mockWorkspaceKind } = setupEditWorkspaceKind();

        visitEditWorkspaceKind(mockWorkspaceKind.name);

        editWorkspaceKind.expandPodTemplateSection();

        editWorkspaceKind.assertPodMetadataSectionVisible();
      });

      it('should add a new label', () => {
        const { mockWorkspaceKind } = setupEditWorkspaceKind();

        visitEditWorkspaceKind(mockWorkspaceKind.name);

        editWorkspaceKind.expandPodTemplateSection();
        editWorkspaceKind.expandLabelsSection();

        editWorkspaceKind.clickAddLabel();
        editWorkspaceKind.typeLabelKey(0, 'test-key');
        editWorkspaceKind.typeLabelValue(0, 'test-value');

        editWorkspaceKind.assertLabelCount(1);
        editWorkspaceKind.assertLabelKey(0, 'test-key');
        editWorkspaceKind.assertLabelValue(0, 'test-value');
      });

      it('should delete a label', () => {
        const { mockWorkspaceKind } = setupEditWorkspaceKind();

        visitEditWorkspaceKind(mockWorkspaceKind.name);

        editWorkspaceKind.expandPodTemplateSection();
        editWorkspaceKind.expandLabelsSection();

        editWorkspaceKind.clickAddLabel();
        editWorkspaceKind.typeLabelKey(0, 'test-key');
        editWorkspaceKind.typeLabelValue(0, 'test-value');

        editWorkspaceKind.assertLabelCount(1);

        editWorkspaceKind.clickDeleteLabel(0);

        editWorkspaceKind.assertLabelCount(0);
      });

      it('should add multiple labels', () => {
        const { mockWorkspaceKind } = setupEditWorkspaceKind();

        visitEditWorkspaceKind(mockWorkspaceKind.name);

        editWorkspaceKind.expandPodTemplateSection();
        editWorkspaceKind.expandLabelsSection();

        editWorkspaceKind.clickAddLabel();
        editWorkspaceKind.typeLabelKey(0, 'label1');
        editWorkspaceKind.typeLabelValue(0, 'value1');

        editWorkspaceKind.clickAddLabel();
        editWorkspaceKind.typeLabelKey(1, 'label2');
        editWorkspaceKind.typeLabelValue(1, 'value2');

        editWorkspaceKind.assertLabelCount(2);
        editWorkspaceKind.assertLabelKey(0, 'label1');
        editWorkspaceKind.assertLabelValue(0, 'value1');
        editWorkspaceKind.assertLabelKey(1, 'label2');
        editWorkspaceKind.assertLabelValue(1, 'value2');
      });

      it('should add a new annotation', () => {
        const { mockWorkspaceKind } = setupEditWorkspaceKind();

        visitEditWorkspaceKind(mockWorkspaceKind.name);

        editWorkspaceKind.expandPodTemplateSection();
        editWorkspaceKind.expandAnnotationsSection();

        editWorkspaceKind.clickAddAnnotation();
        editWorkspaceKind.typeAnnotationKey(0, 'annotation-key');
        editWorkspaceKind.typeAnnotationValue(0, 'annotation-value');

        editWorkspaceKind.assertAnnotationCount(1);
        editWorkspaceKind.assertAnnotationKey(0, 'annotation-key');
        editWorkspaceKind.assertAnnotationValue(0, 'annotation-value');
      });

      it('should delete an annotation', () => {
        const { mockWorkspaceKind } = setupEditWorkspaceKind();

        visitEditWorkspaceKind(mockWorkspaceKind.name);

        editWorkspaceKind.expandPodTemplateSection();
        editWorkspaceKind.expandAnnotationsSection();

        editWorkspaceKind.clickAddAnnotation();
        editWorkspaceKind.typeAnnotationKey(0, 'annotation-key');
        editWorkspaceKind.typeAnnotationValue(0, 'annotation-value');

        editWorkspaceKind.assertAnnotationCount(1);

        editWorkspaceKind.clickDeleteAnnotation(0);

        editWorkspaceKind.assertAnnotationCount(0);
      });

      it('should add multiple annotations', () => {
        const { mockWorkspaceKind } = setupEditWorkspaceKind();

        visitEditWorkspaceKind(mockWorkspaceKind.name);

        editWorkspaceKind.expandPodTemplateSection();
        editWorkspaceKind.expandAnnotationsSection();

        editWorkspaceKind.clickAddAnnotation();
        editWorkspaceKind.typeAnnotationKey(0, 'annotation1');
        editWorkspaceKind.typeAnnotationValue(0, 'value1');

        editWorkspaceKind.clickAddAnnotation();
        editWorkspaceKind.typeAnnotationKey(1, 'annotation2');
        editWorkspaceKind.typeAnnotationValue(1, 'value2');

        editWorkspaceKind.assertAnnotationCount(2);
        editWorkspaceKind.assertAnnotationKey(0, 'annotation1');
        editWorkspaceKind.assertAnnotationValue(0, 'value1');
        editWorkspaceKind.assertAnnotationKey(1, 'annotation2');
        editWorkspaceKind.assertAnnotationValue(1, 'value2');
      });
    });

    describe('Activity Probe', () => {
      const probe = {
        probeIntervalSeconds: 7200,
        minProbeIntervalSeconds: 120,
        podExec: { timeoutSeconds: 30, script: '#!/bin/sh\nexit 0' },
      };
      const pauseRule = { config: { secondsSinceActive: 3600 }, effect: { pauseWorkspace: true } };

      const setupProbe = (
        overrides: Pick<WorkspacekindsWorkspaceKindUpdate, 'activityRules'> & {
          activityProbe?: WorkspacekindsWorkspaceKindUpdate['podTemplate']['activityProbe'];
        } = {},
      ) => {
        const { mockWorkspaceKind, workspaceKindOptions } = setupEditWorkspaceKind();

        const update = buildMockWorkspaceKindUpdate(mockWorkspaceKind, workspaceKindOptions);
        update.podTemplate.activityProbe = overrides.activityProbe;
        update.activityRules = overrides.activityRules;
        cy.interceptApi(
          'GET /api/:apiVersion/workspacekinds/:kind',
          { path: { apiVersion: NOTEBOOKS_API_VERSION, kind: mockWorkspaceKind.name } },
          mockModArchResponse(update),
        ).as('getWorkspaceKind');
        cy.interceptApi(
          'PUT /api/:apiVersion/workspacekinds/:kind',
          { path: { apiVersion: NOTEBOOKS_API_VERSION, kind: mockWorkspaceKind.name } },
          mockModArchResponse(update),
        ).as('saveProbe');
        visitEditWorkspaceKind(mockWorkspaceKind.name);
        editWorkspaceKind.expandPodTemplateSection();
        return { update, mockWorkspaceKind };
      };

      it('exposes probe defaults and groups timing fields responsively', () => {
        cy.viewport(1600, 1000);
        setupProbe();
        editWorkspaceKind.assertActivityProbeEnabled(false);
        editWorkspaceKind.toggleActivityProbe();
        editWorkspaceKind.assertProbeTiming({ label: 'probe interval input', value: 1 });
        editWorkspaceKind.assertProbeTiming({ label: 'minimum probe interval input', value: 5 });
        editWorkspaceKind.assertProbeTiming({ label: 'probe script timeout input', value: 1 });
        editWorkspaceKind.assertProbeSettingsGrouped();
        editWorkspaceKind.assertProbeScriptContains('has_activity');
        editWorkspaceKind.assertProbeTimingLayout(false);
        cy.viewport(768, 1000);
        editWorkspaceKind.assertProbeTimingLayout(true);
      });

      it('saves independent timing and script changes together with a pause rule', () => {
        setupProbe({ activityProbe: probe });
        editWorkspaceKind.setProbeTiming({ label: 'probe interval input', value: 3 });
        editWorkspaceKind.setProbeTiming({ label: 'minimum probe interval input', value: 4 });
        editWorkspaceKind.setProbeTiming({ label: 'probe script timeout input', value: 15 });
        const script = '#!/bin/sh\n# custom activity detection\nexit 0';
        editWorkspaceKind.setProbeScript(script);
        editWorkspaceKind.clickAddActivityRule();
        editWorkspaceKind.submitActivityRuleModal();
        editWorkspaceKind.clickSubmit();
        cy.wait('@saveProbe').then(({ request }) => {
          expect(request.body.data.podTemplate.activityProbe).to.deep.equal({
            probeIntervalSeconds: 10800,
            minProbeIntervalSeconds: 240,
            podExec: { timeoutSeconds: 15, script },
          });
          expect(request.body.data.activityRules[0].effect.pauseWorkspace).to.equal(true);
        });
        workspaceKinds.verifyPageURL();
      });

      it('retains pause rules and submits after the probe is disabled', () => {
        setupProbe({ activityProbe: probe, activityRules: [pauseRule] });
        editWorkspaceKind.toggleActivityProbe();
        editWorkspaceKind.assertActivityRuleRowCount(1);
        editWorkspaceKind.assertProbeDependencyError(false);
        editWorkspaceKind.assertSubmitButtonDisabled(false);
        editWorkspaceKind.clickSubmit();
        cy.wait('@saveProbe').then(({ request }) => {
          expect(request.body.data.podTemplate.activityProbe).to.equal(undefined);
          expect(request.body.data.activityRules).to.deep.equal([pauseRule]);
        });
      });

      it('preserves an existing pause rule without a probe in both form and YAML views', () => {
        setupProbe({ activityRules: [pauseRule] });
        editWorkspaceKind.assertProbeDependencyError(false);
        editWorkspaceKind.clickYamlTab();
        editWorkspaceKind.assertProbeDependencyError(false);
        editWorkspaceKind.assertSubmitButtonDisabled(true);
        editWorkspaceKind.clickFormTab();
        editWorkspaceKind.clickRemoveActivityRule(0);
        editWorkspaceKind.assertProbeDependencyError(false);
        editWorkspaceKind.assertSubmitButtonDisabled(false);
      });

      it('allows rules without the pause effect when no probe is enabled', () => {
        setupProbe({
          activityProbe: probe,
          activityRules: [{ ...pauseRule, effect: { pauseWorkspace: false } }],
        });
        editWorkspaceKind.toggleActivityProbe();
        editWorkspaceKind.assertProbeDependencyError(false);
        editWorkspaceKind.assertSubmitButtonDisabled(false);
      });

      it('preserves probe edits when switching between form and YAML', () => {
        setupProbe({ activityProbe: probe });
        editWorkspaceKind.setProbeTiming({ label: 'probe script timeout input', value: 20 });
        editWorkspaceKind.clickYamlTab();
        editWorkspaceKind.clickFormTab();
        editWorkspaceKind.assertProbeTiming({ label: 'probe script timeout input', value: 20 });
        editWorkspaceKind.assertProbeScriptContains('exit 0');
        editWorkspaceKind.clickSubmit();
        cy.wait('@saveProbe').then(({ request }) => {
          expect(request.body.data.podTemplate.activityProbe.podExec.timeoutSeconds).to.equal(20);
          expect(request.body.data.podTemplate.activityProbe.probeIntervalSeconds).to.equal(7200);
        });
      });

      it('preserves an empty script draft when the API rejects it', () => {
        const { mockWorkspaceKind } = setupProbe({ activityProbe: probe });
        cy.interceptApi(
          'PUT /api/:apiVersion/workspacekinds/:kind',
          { path: { apiVersion: NOTEBOOKS_API_VERSION, kind: mockWorkspaceKind.name } },
          { error: { code: '422', message: 'activityProbe.podExec.script must not be empty' } },
        ).as('emptyProbeScript');
        editWorkspaceKind.setProbeScript('');
        editWorkspaceKind.clickSubmit();
        cy.wait('@emptyProbeScript').then(({ request }) => {
          expect(request.body.data.podTemplate.activityProbe.podExec.script).to.equal('');
        });
        editWorkspaceKind.assertErrorToastVisible();
        editWorkspaceKind.assertProbeTiming({ label: 'probe script timeout input', value: 30 });
      });

      it('surfaces invalid interval errors and preserves the draft for correction', () => {
        const { mockWorkspaceKind } = setupProbe({ activityProbe: probe });
        cy.interceptApi(
          'PUT /api/:apiVersion/workspacekinds/:kind',
          { path: { apiVersion: NOTEBOOKS_API_VERSION, kind: mockWorkspaceKind.name } },
          {
            error: {
              code: '422',
              message: 'minProbeIntervalSeconds must be less than or equal to probeIntervalSeconds',
            },
          },
        ).as('invalidProbe');
        editWorkspaceKind.setProbeTiming({ label: 'minimum probe interval input', value: 121 });
        editWorkspaceKind.clickSubmit();
        cy.wait('@invalidProbe');
        editWorkspaceKind.assertErrorToastVisible();
        editWorkspaceKind.assertProbeTiming({ label: 'minimum probe interval input', value: 121 });
        editWorkspaceKind.assertProbeScriptContains('exit 0');
      });
    });

    describe('Activity Rules', () => {
      it('should display activity rules table when rules exist', () => {
        const { mockWorkspaceKind } = setupEditWorkspaceKind({
          activityRules: [
            {
              config: { secondsSinceActive: 3600, minRunningSeconds: 300 },
              match: [
                {
                  matchNamespace: {
                    selector: { matchLabels: { tier: 'development' } },
                  },
                },
                {
                  matchPodConfig: {
                    selector: { matchLabels: { cpu: '100m' } },
                  },
                },
              ],
              effect: { pauseWorkspace: true },
            },
            {
              config: { secondsSinceActive: 86400 },
              effect: { pauseWorkspace: true },
            },
          ],
        });

        visitEditWorkspaceKind(mockWorkspaceKind.name);

        editWorkspaceKind.expandPodTemplateSection();

        editWorkspaceKind.assertActivityRuleRowCount(2);
        editWorkspaceKind.assertActivityRuleTimeoutCell(0, '1 hour');
        editWorkspaceKind.assertActivityRuleMinRunningCell(0, '5 minutes');
        editWorkspaceKind.assertActivityRuleNamespaceMatchCell(0, 'tier=development');
        editWorkspaceKind.assertActivityRulePodConfigMatchCell(0, 'cpu=100m');
        editWorkspaceKind.assertActivityRuleEffectCell(0, 'Pause Workspace');
        editWorkspaceKind.assertActivityRuleTimeoutCell(1, '1 day');
        editWorkspaceKind.assertActivityRuleMinRunningCell(1, '0 seconds');
        editWorkspaceKind.assertActivityRuleNamespaceMatchCell(1, '-');
        editWorkspaceKind.assertActivityRulePodConfigMatchCell(1, '-');
        editWorkspaceKind.assertActivityRuleEffectCell(0, 'Pause Workspace');
        editWorkspaceKind.assertActivityRuleTimeoutCell(1, '1 day');
        editWorkspaceKind.assertActivityRuleMinRunningCell(1, '0 seconds');
        editWorkspaceKind.assertActivityRuleEffectCell(1, 'Pause Workspace');
      });

      it('should show empty state when no rules exist', () => {
        const { mockWorkspaceKind } = setupEditWorkspaceKind();

        visitEditWorkspaceKind(mockWorkspaceKind.name);

        editWorkspaceKind.expandPodTemplateSection();

        editWorkspaceKind.assertActivityRuleRowCount(0);
        editWorkspaceKind.findAddActivityRuleButton().should('be.visible');
      });

      it('should open modal when clicking Add Rule', () => {
        const { mockWorkspaceKind } = setupEditWorkspaceKind();

        visitEditWorkspaceKind(mockWorkspaceKind.name);

        editWorkspaceKind.expandPodTemplateSection();
        editWorkspaceKind.assertActivityRuleModalVisible(false);

        editWorkspaceKind.clickAddActivityRule();

        editWorkspaceKind.assertActivityRuleModalVisible(true);
      });

      it('should add a new activity rule via the modal', () => {
        const { mockWorkspaceKind } = setupEditWorkspaceKind();

        visitEditWorkspaceKind(mockWorkspaceKind.name);

        editWorkspaceKind.expandPodTemplateSection();
        editWorkspaceKind.assertActivityRuleRowCount(0);

        editWorkspaceKind.clickAddActivityRule();
        editWorkspaceKind.submitActivityRuleModal();

        editWorkspaceKind.assertActivityRuleModalVisible(false);
        editWorkspaceKind.assertActivityRuleRowCount(1);
        editWorkspaceKind.assertActivityRuleTimeoutCell(0, '1 hour');
        editWorkspaceKind.assertActivityRuleEffectCell(0, 'Pause Workspace');
      });

      it('should remove an activity rule', () => {
        const { mockWorkspaceKind } = setupEditWorkspaceKind({
          activityRules: [
            {
              config: { secondsSinceActive: 3600 },
              effect: { pauseWorkspace: true },
            },
          ],
        });

        visitEditWorkspaceKind(mockWorkspaceKind.name);

        editWorkspaceKind.expandPodTemplateSection();
        editWorkspaceKind.assertActivityRuleRowCount(1);

        editWorkspaceKind.clickRemoveActivityRule(0);

        editWorkspaceKind.assertActivityRuleRowCount(0);
      });

      it('should edit an existing activity rule', () => {
        const { mockWorkspaceKind } = setupEditWorkspaceKind({
          activityRules: [
            {
              config: { secondsSinceActive: 3600 },
              effect: { pauseWorkspace: true },
            },
          ],
        });

        visitEditWorkspaceKind(mockWorkspaceKind.name);

        editWorkspaceKind.expandPodTemplateSection();
        editWorkspaceKind.clickEditActivityRule(0);

        editWorkspaceKind.assertActivityRuleModalVisible(true);
        editWorkspaceKind.findActivityRuleModalSubmitButton().should('have.text', 'Save');
      });

      it('should close modal on cancel without adding a rule', () => {
        const { mockWorkspaceKind } = setupEditWorkspaceKind();

        visitEditWorkspaceKind(mockWorkspaceKind.name);

        editWorkspaceKind.expandPodTemplateSection();
        editWorkspaceKind.clickAddActivityRule();
        editWorkspaceKind.assertActivityRuleModalVisible(true);

        editWorkspaceKind.cancelActivityRuleModal();

        editWorkspaceKind.assertActivityRuleModalVisible(false);
        editWorkspaceKind.assertActivityRuleRowCount(0);
      });
    });

    describe('Multiple sections', () => {
      it('should allow multiple sections to be expanded simultaneously', () => {
        const { mockWorkspaceKind } = setupEditWorkspaceKind();

        visitEditWorkspaceKind(mockWorkspaceKind.name);

        editWorkspaceKind.expandPropertiesSection();
        editWorkspaceKind.expandImageConfigSection();
        editWorkspaceKind.expandPodConfigSection();
        editWorkspaceKind.expandPodTemplateSection();

        editWorkspaceKind.assertPropertiesSectionExpanded(true);
        editWorkspaceKind.assertImageConfigSectionExpanded(true);
        editWorkspaceKind.assertPodConfigSectionExpanded(true);
        editWorkspaceKind.assertPodTemplateSectionExpanded(true);
      });
    });

    describe('Form validation', () => {
      it('should display all required fields', () => {
        const { mockWorkspaceKind } = setupEditWorkspaceKind();

        visitEditWorkspaceKind(mockWorkspaceKind.name);

        editWorkspaceKind.expandPropertiesSection();

        editWorkspaceKind.assertWorkspaceKindNameInputVisible();
        editWorkspaceKind.assertIconUrlInputVisible();
        editWorkspaceKind.assertLogoUrlInputVisible();
      });

      it('should allow editing workspace kind name', () => {
        const { mockWorkspaceKind } = setupEditWorkspaceKind();
        const newName = 'Updated Workspace Kind Name';

        visitEditWorkspaceKind(mockWorkspaceKind.name);

        editWorkspaceKind.expandPropertiesSection();

        editWorkspaceKind.typeWorkspaceKindName(newName);

        editWorkspaceKind.assertWorkspaceKindName(newName);
      });

      it('should allow editing description', () => {
        const { mockWorkspaceKind } = setupEditWorkspaceKind();
        const newDescription = 'Updated description for workspace kind';

        visitEditWorkspaceKind(mockWorkspaceKind.name);

        editWorkspaceKind.expandPropertiesSection();

        editWorkspaceKind.typeDescription(newDescription);

        editWorkspaceKind.assertDescription(newDescription);
      });

      it('should allow editing icon URL', () => {
        const { mockWorkspaceKind } = setupEditWorkspaceKind();
        const newIconUrl = 'https://example.com/new-icon.png';

        visitEditWorkspaceKind(mockWorkspaceKind.name);

        editWorkspaceKind.expandPropertiesSection();

        editWorkspaceKind.typeIconUrl(newIconUrl);

        editWorkspaceKind.assertIconUrl(newIconUrl);
      });

      it('should allow editing logo URL', () => {
        const { mockWorkspaceKind } = setupEditWorkspaceKind();
        const newLogoUrl = 'https://example.com/new-logo.png';

        visitEditWorkspaceKind(mockWorkspaceKind.name);

        editWorkspaceKind.expandPropertiesSection();

        editWorkspaceKind.typeLogoUrl(newLogoUrl);

        editWorkspaceKind.assertLogoUrl(newLogoUrl);
      });

      it('should allow toggling hidden state', () => {
        const { mockWorkspaceKind } = setupEditWorkspaceKind({ hidden: false });

        visitEditWorkspaceKind(mockWorkspaceKind.name);

        editWorkspaceKind.expandPropertiesSection();

        editWorkspaceKind.assertHiddenChecked(false);

        editWorkspaceKind.toggleHidden();

        editWorkspaceKind.assertHiddenChecked(true);
      });

      it('should allow editing deprecation message when deprecated', () => {
        const { mockWorkspaceKind } = setupEditWorkspaceKind({
          deprecated: true,
          deprecationMessage: 'Original message',
        });
        const newMessage = 'Updated deprecation message';

        visitEditWorkspaceKind(mockWorkspaceKind.name);

        editWorkspaceKind.expandPropertiesSection();

        editWorkspaceKind.typeDeprecationMessage(newMessage);

        editWorkspaceKind.assertDeprecationMessage(newMessage);
      });
    });
  });

  describe('Save and update', () => {
    it('should enable Save button after editing description', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.assertSubmitButtonDisabled(true);

      editWorkspaceKind.expandPropertiesSection();
      editWorkspaceKind.typeDescription('Updated description');

      editWorkspaceKind.assertSubmitButtonDisabled(false);
    });

    it('should call update API when clicking Save after editing description', () => {
      const { mockWorkspaceKind, workspaceKindOptions } = setupEditWorkspaceKind();

      cy.interceptApi(
        'PUT /api/:apiVersion/workspacekinds/:kind',
        { path: { apiVersion: NOTEBOOKS_API_VERSION, kind: mockWorkspaceKind.name } },
        mockModArchResponse(buildMockWorkspaceKindUpdate(mockWorkspaceKind, workspaceKindOptions)),
      ).as('updateWorkspaceKind');

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.expandPropertiesSection();
      editWorkspaceKind.typeDescription('Updated description');

      editWorkspaceKind.clickSubmit();

      cy.wait('@updateWorkspaceKind').then((interception) => {
        expect(interception.request.method).to.equal('PUT');
        expect(interception.request.body.data.spawner.description).to.equal('Updated description');
        // Untouched ports survive an unrelated save.
        const { ports } =
          interception.request.body.data.podTemplate.options.imageConfig.values[0].spec;
        expect(ports).to.have.length(1);
        expect(ports[0]).to.deep.include({ id: 'http', port: 8888 });
      });

      workspaceKinds.verifyPageURL();
    });

    it('should display error when update API fails', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();
      cy.interceptApi(
        'PUT /api/:apiVersion/workspacekinds/:kind',
        { path: { apiVersion: NOTEBOOKS_API_VERSION, kind: mockWorkspaceKind.name } },
        {
          error: {
            code: '500',
            message: 'Internal server error',
          },
        },
      ).as('updateWorkspaceKindError');
      visitEditWorkspaceKind(mockWorkspaceKind.name);
      editWorkspaceKind.expandPropertiesSection();
      editWorkspaceKind.typeDescription('Updated description');
      editWorkspaceKind.clickSubmit();
      cy.wait('@updateWorkspaceKindError');
      editWorkspaceKind.assertErrorToastVisible();
      editWorkspaceKind.verifyPageURL(mockWorkspaceKind.name);
    });
    it('should display structured 422 validation errors as a list in the error toast on edit', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();
      cy.interceptApi(
        'PUT /api/:apiVersion/workspacekinds/:kind',
        { path: { apiVersion: NOTEBOOKS_API_VERSION, kind: mockWorkspaceKind.name } },
        {
          error: {
            code: '422',
            message: 'request body was invalid',
            cause: {
              validation_errors: [
                {
                  field: 'spec.spawner.displayName',
                  message: "Invalid value: 'displayName' contains invalid pattern",
                  type: FieldErrorType.ErrorTypeInvalid,
                },
              ],
            },
          },
        },
      ).as('updateWorkspaceKind422Error');
      visitEditWorkspaceKind(mockWorkspaceKind.name);
      editWorkspaceKind.expandPropertiesSection();
      editWorkspaceKind.typeDescription('Updated description');
      editWorkspaceKind.clickSubmit();
      cy.wait('@updateWorkspaceKind422Error');
      editWorkspaceKind.assertErrorToastVisible();
      editWorkspaceKind.assertErrorToastContainsListItem(
        "spec.spawner.displayName: Invalid value: 'displayName' contains invalid pattern",
      );
    });
  });

  describe('YAML editor tab', () => {
    it('should display Form and YAML tabs in edit mode', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.assertTabsVisible();
    });

    it('should show Form tab as active by default', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.assertFormTabActive();
      editWorkspaceKind.assertFormPropertiesVisible();
      editWorkspaceKind.assertYamlEditorNotCreated();
    });

    it('should not create the Monaco editor until the YAML tab is opened', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      // The WorkspaceKind has to be loaded before the YAML tab can be opened.
      editWorkspaceKind.assertWorkspaceKindName(mockWorkspaceKind.displayName);

      editWorkspaceKind.assertYamlEditorNotCreated();

      editWorkspaceKind.clickYamlTab();

      editWorkspaceKind.assertYamlEditorVisible();
    });

    it('should switch to YAML tab and show editor', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.clickYamlTab();

      editWorkspaceKind.assertYamlTabActive();
      editWorkspaceKind.assertYamlEditorVisible();
    });

    it('should switch back to Form tab and hide editor', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.clickYamlTab();
      editWorkspaceKind.assertYamlEditorVisible();

      editWorkspaceKind.clickFormTab();
      editWorkspaceKind.assertFormTabActive();
      editWorkspaceKind.assertFormPropertiesVisible();
      editWorkspaceKind.assertYamlEditorNotVisible();
    });

    it('should have Save disabled when no changes are made in Form tab', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.assertSubmitButtonDisabled(true);
    });

    it('should have Save disabled in YAML tab when no changes are made', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.clickYamlTab();

      editWorkspaceKind.assertSubmitButtonDisabled(true);
    });

    it('should show form sections when switching from YAML back to Form', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.clickYamlTab();
      editWorkspaceKind.assertYamlEditorVisible();

      editWorkspaceKind.clickFormTab();

      editWorkspaceKind.assertPropertiesSectionVisible();
      editWorkspaceKind.assertImageConfigSectionVisible();
      editWorkspaceKind.assertPodConfigSectionVisible();
      editWorkspaceKind.assertPodTemplateSectionVisible();
    });
  });

  describe('Revert button', () => {
    it('should display revert button in edit mode', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.assertRevertButtonVisible();
    });

    it('should revert form changes when clicked', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.expandPropertiesSection();
      editWorkspaceKind.typeDescription('Modified description');

      editWorkspaceKind.assertSubmitButtonDisabled(false);

      editWorkspaceKind.clickRevert();

      editWorkspaceKind.assertSubmitButtonDisabled(true);
      editWorkspaceKind.expandPropertiesSection();
      editWorkspaceKind.assertDescription(mockWorkspaceKind.description);
    });

    it('should disable Save after reverting changes', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();

      visitEditWorkspaceKind(mockWorkspaceKind.name);

      editWorkspaceKind.expandPropertiesSection();
      editWorkspaceKind.typeWorkspaceKindName('Changed Name');

      editWorkspaceKind.assertSubmitButtonDisabled(false);

      editWorkspaceKind.clickRevert();

      editWorkspaceKind.assertSubmitButtonDisabled(true);
    });
  });

  describe('Restricted access', () => {
    it('shows the restricted-access message and never fetches the workspace kind on a forbidden list request', () => {
      const { mockWorkspaceKind } = setupForbiddenEditWorkspaceKind();

      // Navigate directly rather than via editWorkspaceKind.visit(), whose helper waits for
      // the form page title that never renders when access is denied.
      cy.visit(`/workspacekinds/${mockWorkspaceKind.name}/edit`);

      cy.wait('@getWorkspaceKindsForbidden').its('response.statusCode').should('eq', 403);

      cy.findByTestId('workspace-kinds-access-empty-state').should('be.visible');
      cy.contains('WorkspaceKind management is restricted to administrators').should('be.visible');

      editWorkspaceKind.findFormProperties().should('not.exist');
      editWorkspaceKind.findSubmitButton().should('not.exist');
      cy.findByTestId('app-page-title').should('not.exist');

      // The guard short-circuits before the form mounts, so the individual kind is never fetched.
      cy.get('@getWorkspaceKind.all').should('have.length', 0);
    });
  });

  describe('Port configuration', () => {
    const openFirstImage = () => {
      editWorkspaceKind.expandImageConfigSection();
      editWorkspaceKind.clickImageTableRowKebab(0);
      editWorkspaceKind.clickEditImage();
    };

    const interceptUpdate = (kind: string, update: WorkspacekindsWorkspaceKindUpdate) =>
      cy
        .interceptApi(
          'PUT /api/:apiVersion/workspacekinds/:kind',
          { path: { apiVersion: NOTEBOOKS_API_VERSION, kind } },
          mockModArchResponse(update),
        )
        .as('updateWorkspaceKind');

    const addPort = (index: number, id: string, port: string) => {
      editWorkspaceKind.clickAddPortButton();
      editWorkspaceKind.selectPortId(index, id);
      editWorkspaceKind.typePortNumber(index, port);
    };

    it('submits non-empty declaration values verbatim and displays API field errors', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();
      const index = buildMockWorkspaceKindUpdate(mockWorkspaceKind).podTemplate.ports.length;
      const field = `spec.podTemplate.ports[${index}].id`;
      const message = 'Port ID does not match the required format';
      cy.interceptApi(
        'PUT /api/:apiVersion/workspacekinds/:kind',
        { path: { apiVersion: NOTEBOOKS_API_VERSION, kind: mockWorkspaceKind.name } },
        {
          error: {
            code: '422',
            message: 'request body was invalid',
            cause: {
              validation_errors: [{ field, message, type: FieldErrorType.ErrorTypeInvalid }],
            },
          },
        },
      ).as('invalidDeclaration');
      visitEditWorkspaceKind(mockWorkspaceKind.name);
      editWorkspaceKind.expandPodTemplateSection();
      cy.findByRole('button', { name: 'Add port declaration' }).click();
      editWorkspaceKind.findPortDeclarationField(index, 'id').type(' Invalid ID ');
      editWorkspaceKind.findPortDeclarationField(index, 'name').type('X');
      cy.findByRole('button', { name: 'Apply port declaration' }).click();
      editWorkspaceKind.clickSubmit();
      cy.wait('@invalidDeclaration').then(({ request }) => {
        expect(request.body.data.podTemplate.ports[index]).to.include({
          id: ' Invalid ID ',
          defaultDisplayName: 'X',
        });
      });
      editWorkspaceKind.assertErrorToastContainsListItem(`${field}: ${message}`);
    });

    it('saves a new declaration and image assignment across both tabs and reopening', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();
      const update = buildMockWorkspaceKindUpdate(mockWorkspaceKind);
      update.podTemplate.ports[0].httpProxy = { removePathPrefix: true };
      cy.interceptApi(
        'GET /api/:apiVersion/workspacekinds/:kind',
        { path: { apiVersion: NOTEBOOKS_API_VERSION, kind: mockWorkspaceKind.name } },
        mockModArchResponse(update),
      ).as('getWorkspaceKind');
      interceptUpdate(mockWorkspaceKind.name, update);
      visitEditWorkspaceKind(mockWorkspaceKind.name);
      editWorkspaceKind.expandPodTemplateSection();
      editWorkspaceKind.assertPortDeclarationsTable(update.podTemplate.ports.length);
      editWorkspaceKind.findPortDeclarationField(0, 'name').should('not.exist');
      cy.findByRole('button', { name: 'Edit port declaration http' }).click();
      editWorkspaceKind.findPortDeclarationField(0, 'name').clear().type('Discarded name');
      cy.findByRole('button', { name: 'Cancel port declaration edit' }).click();
      cy.findByRole('button', { name: 'Edit port declaration http' }).click();
      editWorkspaceKind
        .findPortDeclarationField(0, 'name')
        .should('have.value', 'HTTP')
        .clear()
        .type('Web UI');
      cy.findByRole('button', { name: 'Apply port declaration' }).click();
      cy.findByRole('button', { name: 'Add port declaration' }).click();
      const index = update.podTemplate.ports.length;
      editWorkspaceKind.assertPortDeclarationsTable(index + 1);
      editWorkspaceKind.findPortDeclarationField(index, 'id').type('discarded{esc}');
      editWorkspaceKind.assertPortDeclarationsTable(index);
      cy.findByRole('button', { name: 'Add port declaration' }).click();
      editWorkspaceKind
        .findPortDeclarationField(index, 'id')
        .should('have.value', '')
        .type('metrics');
      editWorkspaceKind.findPortDeclarationField(index, 'name').type('Metrics{enter}');
      editWorkspaceKind.findPortDeclarationField(index, 'name').should('not.exist');
      openFirstImage();
      addPort(1, 'metrics', '9090');
      editWorkspaceKind.submitImageModal();
      editWorkspaceKind.clickYamlTab();
      editWorkspaceKind.clickFormTab();
      editWorkspaceKind.expandPodTemplateSection();
      cy.findByRole('cell', { name: 'metrics' }).should('exist');
      editWorkspaceKind.clickYamlTab();
      editWorkspaceKind.clickSubmit();
      cy.wait('@updateWorkspaceKind').then(({ request }) => {
        const saved = request.body.data;
        expect(saved.podTemplate.ports[0]).to.deep.equal({
          ...update.podTemplate.ports[0],
          defaultDisplayName: 'Web UI',
        });
        expect(saved.podTemplate.ports[index]).to.deep.equal({
          id: 'metrics',
          defaultDisplayName: 'Metrics',
          protocol: 'HTTP',
        });
        expect(saved.podTemplate.options.imageConfig.values[0].spec.ports[1]).to.deep.equal({
          id: 'metrics',
          port: 9090,
        });
        cy.interceptApi(
          'GET /api/:apiVersion/workspacekinds/:kind',
          { path: { apiVersion: NOTEBOOKS_API_VERSION, kind: mockWorkspaceKind.name } },
          mockModArchResponse(saved),
        ).as('getSaved');
      });
      editWorkspaceKind.visit(mockWorkspaceKind.name);
      cy.wait('@getSaved');
      editWorkspaceKind.expandPodTemplateSection();
      cy.findByRole('cell', { name: 'Metrics' }).should('exist');
      openFirstImage();
      editWorkspaceKind.assertPortIdCell(1, 'metrics');
      editWorkspaceKind.assertPortNumberCell(1, '9090');
    });

    for (const tab of ['Form', 'YAML']) {
      it(`submits the applied draft from ${tab} without revalidating declarations`, () => {
        const { mockWorkspaceKind } = setupEditWorkspaceKind();
        const update = buildMockWorkspaceKindUpdate(mockWorkspaceKind);
        update.podTemplate.ports[0].defaultDisplayName = '';
        cy.interceptApi(
          'GET /api/:apiVersion/workspacekinds/:kind',
          { path: { apiVersion: NOTEBOOKS_API_VERSION, kind: mockWorkspaceKind.name } },
          mockModArchResponse(update),
        ).as('getWorkspaceKind');
        interceptUpdate(mockWorkspaceKind.name, update);
        visitEditWorkspaceKind(mockWorkspaceKind.name);
        editWorkspaceKind.expandPropertiesSection();
        editWorkspaceKind.typeDescription('Updated description');
        if (tab === 'YAML') {
          editWorkspaceKind.clickYamlTab();
        }
        editWorkspaceKind.clickSubmit();
        cy.wait('@updateWorkspaceKind')
          .its('request.body.data.podTemplate.ports')
          .should('deep.equal', update.podTemplate.ports);
      });
    }

    it('validates new declarations on Apply and referenced IDs on rename and removal', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();
      const update = buildMockWorkspaceKindUpdate(mockWorkspaceKind);
      const index = update.podTemplate.ports.length;
      const referenceError = `Image "${update.podTemplate.options.imageConfig.values[0].id}" still uses port "http". Update its port assignment first.`;
      visitEditWorkspaceKind(mockWorkspaceKind.name);
      editWorkspaceKind.expandPodTemplateSection();
      cy.findByRole('button', { name: 'Add port declaration' }).click();
      cy.findByRole('button', { name: 'Apply port declaration' }).click();
      cy.contains('Default display name is required.').should('be.visible');
      editWorkspaceKind.findPortDeclarationField(index, 'name').type('Metrics');
      editWorkspaceKind.findPortDeclarationField(index, 'id').type('http{enter}');
      cy.contains('ID "http" is already declared.').should('be.visible');
      editWorkspaceKind.findPortDeclarationField(index, 'id').clear().type('metrics{enter}');
      cy.findByRole('button', { name: 'Remove port declaration metrics' }).click();
      editWorkspaceKind.assertPortDeclarationsTable(index);
      cy.findByRole('button', { name: 'Remove port declaration http' }).click();
      cy.contains(referenceError).should('be.visible');
      editWorkspaceKind.assertPortDeclarationsTable(index);
      cy.findByRole('button', { name: 'Edit port declaration http' }).click();
      editWorkspaceKind.findPortDeclarationField(0, 'id').clear().type('web{enter}');
      cy.contains(referenceError).should('be.visible');
      editWorkspaceKind.findPortDeclarationField(0, 'id').should('have.value', 'web');
      cy.findByRole('button', { name: 'Cancel port declaration edit' }).click();
      cy.contains(referenceError).should('not.exist');
      cy.findByRole('button', { name: 'Edit port declaration http' }).should('be.visible');
    });

    it('adds, edits and removes ports, then shows the saved ports on the next visit', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();
      interceptUpdate(mockWorkspaceKind.name, buildMockWorkspaceKindUpdate(mockWorkspaceKind));
      visitEditWorkspaceKind(mockWorkspaceKind.name);
      openFirstImage();

      editWorkspaceKind.assertPortRowCount(1);
      editWorkspaceKind.assertPortRemoveDisabled(0, true);

      // Build http(0), jupyter(1), tf(2), edit the existing row, then drop the middle one.
      addPort(1, 'jupyter', '8889');
      addPort(2, 'tf', '6006');
      editWorkspaceKind.typePortDisplayName(0, 'HTTP Main');
      editWorkspaceKind.clickPortRemove(1);
      // Re-adding after a removal must land on a fresh, blank row.
      editWorkspaceKind.clickAddPortButton();
      editWorkspaceKind.assertPortNumberCell(2, '');
      editWorkspaceKind.selectPortId(2, 'jupyter');
      editWorkspaceKind.typePortNumber(2, '8890');
      editWorkspaceKind.typePortDisplayName(2, 'JupyterLab');
      editWorkspaceKind.submitImageModal();
      editWorkspaceKind.clickSubmit();

      cy.wait('@updateWorkspaceKind').then((interception) => {
        const body = interception.request.body.data;
        expect(body.spawner.displayName).to.equal(mockWorkspaceKind.displayName);
        expect(body.podTemplate.options.imageConfig.values[0].spec.ports).to.deep.equal([
          { id: 'http', displayName: 'HTTP Main', port: 8888 },
          { id: 'tf', port: 6006 },
          { id: 'jupyter', displayName: 'JupyterLab', port: 8890 },
        ]);
        // Serve the saved payload on the next visit.
        cy.interceptApi(
          'GET /api/:apiVersion/workspacekinds/:kind',
          { path: { apiVersion: NOTEBOOKS_API_VERSION, kind: mockWorkspaceKind.name } },
          mockModArchResponse(body),
        ).as('getSavedWorkspaceKind');
      });

      editWorkspaceKind.visit(mockWorkspaceKind.name);
      cy.wait('@getSavedWorkspaceKind');
      openFirstImage();
      editWorkspaceKind.assertPortRowCount(3);
      editWorkspaceKind.assertPortIdCell(0, 'http');
      editWorkspaceKind.assertPortDisplayNameCell(0, 'HTTP Main');
      editWorkspaceKind.assertPortIdCell(1, 'tf');
      editWorkspaceKind.assertPortNumberCell(1, '6006');
      editWorkspaceKind.assertPortIdCell(2, 'jupyter');
      editWorkspaceKind.assertPortNumberCell(2, '8890');
      editWorkspaceKind.assertPortDisplayNameCell(2, 'JupyterLab');
    });

    it('disables image Save while any port row is invalid', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();
      visitEditWorkspaceKind(mockWorkspaceKind.name);
      openFirstImage();
      editWorkspaceKind.assertImageModalSaveDisabled(false);

      // A new row blocks Save but shows no errors until it is edited.
      editWorkspaceKind.clickAddPortButton();
      editWorkspaceKind.assertImageModalSaveDisabled(true);
      cy.contains('Port ID is required').should('not.exist');
      editWorkspaceKind.assertPortIdOptionMissing(1, 'http');

      editWorkspaceKind.selectPortId(1, 'jupyter');
      editWorkspaceKind.assertPortIdOptionMissing(0, 'jupyter');
      editWorkspaceKind.typePortNumber(1, '8888');
      cy.contains('Port number is already in use').should('be.visible');
      editWorkspaceKind.assertImageModalSaveDisabled(true);

      editWorkspaceKind.typePortNumber(1, '0');
      cy.contains('Port must be between 1 and 65535').should('be.visible');
      editWorkspaceKind.assertImageModalSaveDisabled(true);

      editWorkspaceKind.typePortNumber(1, '8889');
      editWorkspaceKind.typePortDisplayName(1, 'X');
      cy.contains('Display name must be at least 2 characters').should('be.visible');
      editWorkspaceKind.assertImageModalSaveDisabled(true);

      // Display name is optional, so clearing it makes the row valid.
      editWorkspaceKind.findPortDisplayNameInput(1).clear();
      editWorkspaceKind.assertImageModalSaveDisabled(false);
    });

    it('discards port changes when the image modal is cancelled', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();
      visitEditWorkspaceKind(mockWorkspaceKind.name);
      openFirstImage();

      addPort(1, 'jupyter', '8889');
      editWorkspaceKind.assertPortRowCount(2);
      editWorkspaceKind.cancelImageModal();

      openFirstImage();
      editWorkspaceKind.assertPortRowCount(1);
      editWorkspaceKind.assertPortIdCell(0, 'http');
    });

    it('keeps ports when switching Form → YAML → Form', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();
      visitEditWorkspaceKind(mockWorkspaceKind.name);
      openFirstImage();
      addPort(1, 'jupyter', '8889');
      editWorkspaceKind.submitImageModal();

      editWorkspaceKind.clickYamlTab();
      editWorkspaceKind.assertYamlTabActive();
      editWorkspaceKind.clickFormTab();
      editWorkspaceKind.assertFormTabActive();

      openFirstImage();
      editWorkspaceKind.assertPortRowCount(2);
      editWorkspaceKind.assertPortIdCell(0, 'http');
      editWorkspaceKind.assertPortNumberCell(0, '8888');
      editWorkspaceKind.assertPortIdCell(1, 'jupyter');
      editWorkspaceKind.assertPortNumberCell(1, '8889');
    });

    // The CRD requires at least one port, but an empty list from the API must not crash the form.
    it('disables image Save for an image loaded with no ports', () => {
      const { mockWorkspaceKind } = setupEditWorkspaceKind();
      const emptyPortsUpdate = buildMockWorkspaceKindUpdate(mockWorkspaceKind);
      emptyPortsUpdate.podTemplate.options.imageConfig.values[0].spec.ports = [];
      cy.interceptApi(
        'GET /api/:apiVersion/workspacekinds/:kind',
        { path: { apiVersion: NOTEBOOKS_API_VERSION, kind: mockWorkspaceKind.name } },
        mockModArchResponse(emptyPortsUpdate),
      ).as('getWorkspaceKindEmptyPorts');

      editWorkspaceKind.visit(mockWorkspaceKind.name);
      cy.wait('@getWorkspaceKindEmptyPorts');
      openFirstImage();

      editWorkspaceKind.findPortsTable().should('not.exist');
      editWorkspaceKind.findAddPortButton().should('be.visible');
      editWorkspaceKind.assertImageModalSaveDisabled(true);
    });
  });
});
