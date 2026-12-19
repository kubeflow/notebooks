import { mockModArchResponse } from 'mod-arch-core';
import {
  workspaceKinds,
  workspaceKindDetailsDrawer,
  deleteModal,
} from '~/__tests__/cypress/cypress/pages/workspaceKinds/workspaceKinds';
import {
  buildMockListValuesData,
  buildMockNamespace,
  buildMockWorkspaceKind,
} from '~/shared/mock/mockBuilder';
import { interceptListValues } from '~/__tests__/cypress/cypress/utils/testBuilders';
import { NOTEBOOKS_API_VERSION } from '~/__tests__/cypress/cypress/support/commands/api';
import type { WorkspacekindsWorkspaceKindListItem } from '~/generated/data-contracts';
import { createWorkspaceKind } from '~/__tests__/cypress/cypress/pages/workspaceKinds/createWorkspaceKind';
import { editWorkspaceKind } from '~/__tests__/cypress/cypress/pages/workspaceKinds/editWorkspaceKind';

const DEFAULT_NAMESPACE = 'default';
const TOTAL_FILTER_TEST_WORKSPACEKINDS = 6;
const DEFAULT_PAGE_SIZE = 10;

type WorkspaceKindsSetup = {
  mockWorkspaceKinds: WorkspacekindsWorkspaceKindListItem[];
};

const setupWorkspaceKinds = (count: number): WorkspaceKindsSetup => {
  const mockWorkspaceKinds = Array.from({ length: count }, (_, index) =>
    buildMockWorkspaceKind({
      name: `workspace-kind-${index}`,
    }),
  );

  const mockNamespace = buildMockNamespace({ name: DEFAULT_NAMESPACE });

  cy.interceptApi(
    'GET /api/:apiVersion/namespaces',
    { path: { apiVersion: NOTEBOOKS_API_VERSION } },
    mockModArchResponse([mockNamespace]),
  ).as('getNamespaces');

  cy.interceptApi(
    'GET /api/:apiVersion/workspacekinds',
    { path: { apiVersion: NOTEBOOKS_API_VERSION } },
    mockModArchResponse(mockWorkspaceKinds),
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

  return { mockWorkspaceKinds };
};

const createFilterTestWorkspaceKinds = (): WorkspacekindsWorkspaceKindListItem[] => [
  buildMockWorkspaceKind({
    name: 'jupyterlab',
    displayName: 'JupyterLab',
    description: 'A workspace for JupyterLab notebooks',
    deprecated: false,
  }),
  buildMockWorkspaceKind({
    name: 'vscode',
    displayName: 'VS Code',
    description: 'A workspace for VS Code development',
    deprecated: false,
  }),
  buildMockWorkspaceKind({
    name: 'r-studio',
    displayName: 'RStudio',
    description: 'A workspace for RStudio statistical computing',
    deprecated: false,
  }),
  buildMockWorkspaceKind({
    name: 'old-jupyterlab',
    displayName: 'Old JupyterLab',
    description: 'Legacy JupyterLab workspace kind',
    deprecated: true,
    deprecationMessage: 'This workspace kind is deprecated. Use jupyterlab instead.',
  }),
  buildMockWorkspaceKind({
    name: 'legacy-notebook',
    displayName: 'Legacy Notebook',
    description: 'Old notebook workspace kind',
    deprecated: true,
    deprecationMessage: 'This workspace kind is no longer supported.',
  }),
  buildMockWorkspaceKind({
    name: 'tensorflow',
    displayName: 'TensorFlow',
    description: 'A workspace optimized for TensorFlow machine learning',
    deprecated: false,
  }),
];

const visitWorkspaceKinds = () => {
  workspaceKinds.visit();
  cy.wait('@getWorkspaceKinds');
};

describe('WorkspaceKinds', () => {
  describe('Basic', () => {
    it('should display the correct number of workspace kinds', () => {
      const { mockWorkspaceKinds } = setupWorkspaceKinds(5);

      visitWorkspaceKinds();

      workspaceKinds.assertWorkspaceKindCount(mockWorkspaceKinds.length);
    });

    it('should display workspace kind name, description, status, and workspace count in each table row', () => {
      const { mockWorkspaceKinds } = setupWorkspaceKinds(3);

      cy.interceptApi(
        'GET /api/:apiVersion/workspaces',
        { path: { apiVersion: NOTEBOOKS_API_VERSION } },
        mockModArchResponse([]),
      ).as('getAllWorkspaces');

      visitWorkspaceKinds();

      workspaceKinds.assertWorkspaceKindCount(mockWorkspaceKinds.length);
      workspaceKinds.findWorkspaceKindsTableRows().each((_, index) => {
        workspaceKinds.assertWorkspaceKindRowName(index, mockWorkspaceKinds[index].name);
        workspaceKinds.assertWorkspaceKindRowDescription(
          index,
          mockWorkspaceKinds[index].description,
        );
        workspaceKinds.assertWorkspaceKindRowStatus(index, 'Active');
        workspaceKinds.assertWorkspaceKindRowWorkspaceCount(index, 10);
      });
    });

    it('should display error icon when loading workspace counts fails', () => {
      const mockNamespace = buildMockNamespace({ name: DEFAULT_NAMESPACE });
      const mockWorkspaceKind = buildMockWorkspaceKind({ name: 'test-kind' });

      cy.interceptApi(
        'GET /api/:apiVersion/namespaces',
        { path: { apiVersion: NOTEBOOKS_API_VERSION } },
        mockModArchResponse([mockNamespace]),
      ).as('getNamespaces');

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
        {
          error: {
            code: '500',
            message: 'Failed to load workspace counts',
          },
        },
      ).as('getAllWorkspacesError');

      visitWorkspaceKinds();

      cy.wait('@getAllWorkspacesError');

      workspaceKinds.assertWorkspaceCountErrorPopoverExists(0);
    });

    it('should display deprecated status for deprecated workspace kinds', () => {
      const mockWorkspaceKind = buildMockWorkspaceKind({
        name: 'deprecated-kind',
        deprecated: true,
        deprecationMessage: 'This kind is deprecated',
      });

      const mockNamespace = buildMockNamespace({ name: DEFAULT_NAMESPACE });

      cy.interceptApi(
        'GET /api/:apiVersion/namespaces',
        { path: { apiVersion: NOTEBOOKS_API_VERSION } },
        mockModArchResponse([mockNamespace]),
      ).as('getNamespaces');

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

      visitWorkspaceKinds();

      workspaceKinds.assertWorkspaceKindRowStatus(0, 'Deprecated');
    });

    it('should display correct workspace count when workspaces exist', () => {
      const mockWorkspaceKind = buildMockWorkspaceKind({
        name: 'jupyterlab',
        clusterMetrics: {
          workspacesCount: 5,
        },
      });

      const mockNamespace = buildMockNamespace({ name: DEFAULT_NAMESPACE });

      cy.interceptApi(
        'GET /api/:apiVersion/namespaces',
        { path: { apiVersion: NOTEBOOKS_API_VERSION } },
        mockModArchResponse([mockNamespace]),
      ).as('getNamespaces');

      cy.interceptApi(
        'GET /api/:apiVersion/workspacekinds',
        { path: { apiVersion: NOTEBOOKS_API_VERSION } },
        mockModArchResponse([mockWorkspaceKind]),
      ).as('getWorkspaceKinds');

      cy.interceptApi(
        'GET /api/:apiVersion/workspaces',
        { path: { apiVersion: NOTEBOOKS_API_VERSION } },
        mockModArchResponse([]),
      ).as('getAllWorkspaces');

      cy.interceptApi(
        'GET /api/:apiVersion/workspaces/:namespace',
        { path: { apiVersion: NOTEBOOKS_API_VERSION, namespace: mockNamespace.name } },
        mockModArchResponse([]),
      ).as('getWorkspaces');

      visitWorkspaceKinds();

      workspaceKinds.assertWorkspaceKindRowWorkspaceCount(0, 5);
    });

    it('should navigate to create workspace kind page when create button is clicked', () => {
      setupWorkspaceKinds(1);

      visitWorkspaceKinds();

      workspaceKinds.findCreateWorkspaceKindButton().click();
      createWorkspaceKind.verifyPageURL();
    });
  });

  describe('Empty state', () => {
    it('should display empty state when no workspace kinds are available', () => {
      setupWorkspaceKinds(0);

      visitWorkspaceKinds();

      workspaceKinds.assertWorkspaceKindCount(0);
      workspaceKinds.assertEmptyStateVisible();
    });
  });

  describe('Filter', () => {
    beforeEach(() => {
      const mockWorkspaceKinds = createFilterTestWorkspaceKinds();
      const mockNamespace = buildMockNamespace({ name: DEFAULT_NAMESPACE });

      cy.interceptApi(
        'GET /api/:apiVersion/namespaces',
        { path: { apiVersion: NOTEBOOKS_API_VERSION } },
        mockModArchResponse([mockNamespace]),
      ).as('getNamespaces');

      cy.interceptApi(
        'GET /api/:apiVersion/workspacekinds',
        { path: { apiVersion: NOTEBOOKS_API_VERSION } },
        mockModArchResponse(mockWorkspaceKinds),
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

      visitWorkspaceKinds();
    });

    it('should filter workspace kinds by name', () => {
      workspaceKinds.assertWorkspaceKindCount(TOTAL_FILTER_TEST_WORKSPACEKINDS);

      workspaceKinds.applyNameFilter('jupyterlab');
      workspaceKinds.assertWorkspaceKindCount(2);

      workspaceKinds.clearAllFilters();
      workspaceKinds.applyNameFilter('vscode');
      workspaceKinds.assertWorkspaceKindCount(1);

      workspaceKinds.clearAllFilters();
      workspaceKinds.applyNameFilter('nonexistent');
      workspaceKinds.assertWorkspaceKindCount(0);
      workspaceKinds.assertEmptyStateVisible();
    });

    it('should filter workspace kinds by description', () => {
      workspaceKinds.assertWorkspaceKindCount(TOTAL_FILTER_TEST_WORKSPACEKINDS);

      workspaceKinds.applyDescriptionFilter('JupyterLab');
      workspaceKinds.assertWorkspaceKindCount(2);

      workspaceKinds.clearAllFilters();
      workspaceKinds.applyDescriptionFilter('machine learning');
      workspaceKinds.assertWorkspaceKindCount(1);

      workspaceKinds.clearAllFilters();
      workspaceKinds.applyDescriptionFilter('nonexistent description');
      workspaceKinds.assertWorkspaceKindCount(0);
      workspaceKinds.assertEmptyStateVisible();
    });

    it('should filter workspace kinds by status', () => {
      workspaceKinds.assertWorkspaceKindCount(TOTAL_FILTER_TEST_WORKSPACEKINDS);

      workspaceKinds.applyStatusFilter('Active');
      workspaceKinds.assertWorkspaceKindCount(4);

      workspaceKinds.clearAllFilters();
      workspaceKinds.applyStatusFilter('Deprecated');
      workspaceKinds.assertWorkspaceKindCount(2);
    });

    it('should apply multiple filters simultaneously', () => {
      workspaceKinds.applyNameFilter('jupyterlab');
      workspaceKinds.assertWorkspaceKindCount(2);

      workspaceKinds.applyStatusFilter('Active');
      workspaceKinds.assertWorkspaceKindCount(1);
    });

    it('should remove individual filters from a multi-filter selection', () => {
      workspaceKinds.applyNameFilter('jupyterlab');
      workspaceKinds.applyStatusFilter('Active');

      workspaceKinds.assertWorkspaceKindCount(1);

      workspaceKinds.removeFilter('Status');
      workspaceKinds.assertWorkspaceKindCount(2);
    });

    it('should clear all filters and display all workspace kinds', () => {
      workspaceKinds.assertWorkspaceKindCount(TOTAL_FILTER_TEST_WORKSPACEKINDS);

      workspaceKinds.applyNameFilter('jupyterlab');
      workspaceKinds.applyStatusFilter('Active');

      workspaceKinds.assertWorkspaceKindCount(1);

      workspaceKinds.clearAllFilters();
      workspaceKinds.assertWorkspaceKindCount(TOTAL_FILTER_TEST_WORKSPACEKINDS);
    });

    it('should display empty state when filters return no results', () => {
      workspaceKinds.applyNameFilter('NonExistentWorkspaceKind');

      workspaceKinds.assertWorkspaceKindCount(0);
      workspaceKinds.assertEmptyStateVisible();
    });

    it('should match lowercase search against mixed case name (case-insensitive)', () => {
      workspaceKinds.applyNameFilter('jupyterlab');
      workspaceKinds.assertWorkspaceKindCount(2); // jupyterlab, old-jupyterlab
    });

    it('should match uppercase search against lowercase name (case-insensitive)', () => {
      workspaceKinds.applyNameFilter('VSCODE');
      workspaceKinds.assertWorkspaceKindCount(1);
    });

    it('should match mixed case search in description (case-insensitive)', () => {
      workspaceKinds.applyDescriptionFilter('TENSORFLOW');
      workspaceKinds.assertWorkspaceKindCount(1);
    });

    it('should support regex pattern matching with start anchor', () => {
      workspaceKinds.applyNameFilter('^old');
      workspaceKinds.assertWorkspaceKindCount(1); // old-jupyterlab
    });

    it('should support regex pattern matching with alternation', () => {
      workspaceKinds.applyNameFilter('jupyterlab|vscode');
      workspaceKinds.assertWorkspaceKindCount(3); // jupyterlab, old-jupyterlab, vscode
    });

    it('should support regex pattern matching with end anchor', () => {
      workspaceKinds.applyNameFilter('notebook$');
      workspaceKinds.assertWorkspaceKindCount(1); // legacy-notebook
    });

    it('should handle invalid regex gracefully', () => {
      workspaceKinds.applyNameFilter('[invalid');
      workspaceKinds.assertWorkspaceKindCount(0);
    });

    it('should filter names containing special characters (dashes)', () => {
      workspaceKinds.applyNameFilter('r-studio');
      workspaceKinds.assertWorkspaceKindCount(1);
    });

    it('should display all filter attribute options', () => {
      workspaceKinds.assertFilterDropdownOptionsExist(['name', 'description', 'status']);
    });

    it('should preserve filter values when switching between filter types', () => {
      workspaceKinds.applyNameFilter('jupyterlab');
      workspaceKinds.assertWorkspaceKindCount(2);

      workspaceKinds.applyStatusFilter('Active');

      workspaceKinds.assertWorkspaceKindCount(1); // Only active jupyterlab
    });

    it('should show filter chips when multiple filters are applied', () => {
      workspaceKinds.applyNameFilter('jupyterlab');
      workspaceKinds.applyStatusFilter('Deprecated');

      workspaceKinds.findFilterChip('jupyterlab').should('exist');
      workspaceKinds.findFilterChip('Deprecated').should('exist');
    });

    it('should remove filter via clear all', () => {
      workspaceKinds.applyNameFilter('jupyterlab');
      workspaceKinds.assertWorkspaceKindCount(2);

      workspaceKinds.clearAllFilters();
      workspaceKinds.assertWorkspaceKindCount(TOTAL_FILTER_TEST_WORKSPACEKINDS);
    });

    it('should remove individual filter from multiple active filters', () => {
      workspaceKinds.applyNameFilter('jupyterlab');
      workspaceKinds.applyStatusFilter('Deprecated');
      workspaceKinds.assertWorkspaceKindCount(1); // old-jupyterlab

      workspaceKinds.removeFilter('Status');

      workspaceKinds.assertWorkspaceKindCount(2);
      workspaceKinds.findFilterChip('jupyterlab').should('exist');
    });
  });

  describe('Sorting', () => {
    it('should sort workspace kinds by name', () => {
      const mockWorkspaceKinds = [
        buildMockWorkspaceKind({ name: 'zebra-kind', displayName: 'Zebra' }),
        buildMockWorkspaceKind({ name: 'alpha-kind', displayName: 'Alpha' }),
        buildMockWorkspaceKind({ name: 'beta-kind', displayName: 'Beta' }),
      ];

      const mockNamespace = buildMockNamespace({ name: DEFAULT_NAMESPACE });

      cy.interceptApi(
        'GET /api/:apiVersion/namespaces',
        { path: { apiVersion: NOTEBOOKS_API_VERSION } },
        mockModArchResponse([mockNamespace]),
      ).as('getNamespaces');

      cy.interceptApi(
        'GET /api/:apiVersion/workspacekinds',
        { path: { apiVersion: NOTEBOOKS_API_VERSION } },
        mockModArchResponse(mockWorkspaceKinds),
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

      visitWorkspaceKinds();

      // Click on Name column header to sort
      workspaceKinds.findColumnHeader('Name').click();

      // Verify ascending order
      workspaceKinds.assertWorkspaceKindRowName(0, 'alpha-kind');
      workspaceKinds.assertWorkspaceKindRowName(1, 'beta-kind');
      workspaceKinds.assertWorkspaceKindRowName(2, 'zebra-kind');

      // Click again for descending order
      workspaceKinds.findColumnHeader('Name').click();

      // Verify descending order
      workspaceKinds.assertWorkspaceKindRowName(0, 'zebra-kind');
      workspaceKinds.assertWorkspaceKindRowName(1, 'beta-kind');
      workspaceKinds.assertWorkspaceKindRowName(2, 'alpha-kind');
    });

    it('should sort workspace kinds by status', () => {
      const mockWorkspaceKinds = [
        buildMockWorkspaceKind({ name: 'active-kind-1', deprecated: false }),
        buildMockWorkspaceKind({ name: 'deprecated-kind', deprecated: true }),
        buildMockWorkspaceKind({ name: 'active-kind-2', deprecated: false }),
      ];

      const mockNamespace = buildMockNamespace({ name: DEFAULT_NAMESPACE });

      cy.interceptApi(
        'GET /api/:apiVersion/namespaces',
        { path: { apiVersion: NOTEBOOKS_API_VERSION } },
        mockModArchResponse([mockNamespace]),
      ).as('getNamespaces');

      cy.interceptApi(
        'GET /api/:apiVersion/workspacekinds',
        { path: { apiVersion: NOTEBOOKS_API_VERSION } },
        mockModArchResponse(mockWorkspaceKinds),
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

      visitWorkspaceKinds();

      // Click on Status column header to sort
      workspaceKinds.findColumnHeader('Status').click();

      // Verify that active kinds come first (false < true)
      workspaceKinds.assertWorkspaceKindRowName(0, 'active-kind-1');
      workspaceKinds.assertWorkspaceKindRowName(1, 'active-kind-2');
      workspaceKinds.assertWorkspaceKindRowName(2, 'deprecated-kind');

      // Click again for descending order
      workspaceKinds.findColumnHeader('Status').click();

      // Verify that deprecated comes first
      workspaceKinds.assertWorkspaceKindRowName(0, 'deprecated-kind');
    });
  });

  describe('Pagination', () => {
    it('should navigate through pages of workspace kinds', () => {
      const { mockWorkspaceKinds } = setupWorkspaceKinds(25);

      visitWorkspaceKinds();

      // First page
      workspaceKinds.assertWorkspaceKindCount(DEFAULT_PAGE_SIZE);
      workspaceKinds.assertPaginationExists();
      workspaceKinds.assertWorkspaceKindRowName(0, mockWorkspaceKinds[0].name);
      workspaceKinds.assertWorkspaceKindRowName(9, mockWorkspaceKinds[9].name);
      workspaceKinds.assertPaginationRange({ firstItem: 1, lastItem: 10, totalItems: 25 });

      // Second page
      workspaceKinds.goToNextPage();
      workspaceKinds.assertWorkspaceKindCount(DEFAULT_PAGE_SIZE);
      workspaceKinds.assertWorkspaceKindRowName(0, mockWorkspaceKinds[10].name);
      workspaceKinds.assertWorkspaceKindRowName(9, mockWorkspaceKinds[19].name);
      workspaceKinds.assertPaginationRange({ firstItem: 11, lastItem: 20, totalItems: 25 });

      // Third page
      workspaceKinds.goToNextPage();
      workspaceKinds.assertWorkspaceKindCount(5);
      workspaceKinds.assertWorkspaceKindRowName(0, mockWorkspaceKinds[20].name);
      workspaceKinds.assertWorkspaceKindRowName(4, mockWorkspaceKinds[24].name);
      workspaceKinds.assertPaginationRange({ firstItem: 21, lastItem: 25, totalItems: 25 });

      // Back to second page
      workspaceKinds.goToPreviousPage();
      workspaceKinds.assertWorkspaceKindCount(DEFAULT_PAGE_SIZE);
      workspaceKinds.assertWorkspaceKindRowName(0, mockWorkspaceKinds[10].name);
      workspaceKinds.assertPaginationRange({ firstItem: 11, lastItem: 20, totalItems: 25 });

      // Back to first page
      workspaceKinds.goToPreviousPage();
      workspaceKinds.assertWorkspaceKindCount(DEFAULT_PAGE_SIZE);
      workspaceKinds.assertWorkspaceKindRowName(0, mockWorkspaceKinds[0].name);
      workspaceKinds.assertWorkspaceKindRowName(9, mockWorkspaceKinds[9].name);
      workspaceKinds.assertPaginationRange({ firstItem: 1, lastItem: 10, totalItems: 25 });
    });

    it('should handle exactly one page of workspace kinds with disabled controls', () => {
      setupWorkspaceKinds(DEFAULT_PAGE_SIZE);

      visitWorkspaceKinds();

      workspaceKinds.assertWorkspaceKindCount(DEFAULT_PAGE_SIZE);
      workspaceKinds.assertPaginationExists();
      workspaceKinds.assertPrevNextDisabled();
      workspaceKinds.assertPaginationRange({ firstItem: 1, lastItem: 10, totalItems: 10 });
    });

    it('should reset pagination when applying filters', () => {
      const { mockWorkspaceKinds } = setupWorkspaceKinds(25);

      visitWorkspaceKinds();

      // Navigate to page 3
      workspaceKinds.goToNextPage();
      workspaceKinds.goToNextPage();
      workspaceKinds.assertWorkspaceKindCount(5);
      workspaceKinds.assertWorkspaceKindRowName(0, mockWorkspaceKinds[20].name);

      const targetWorkspaceKind = mockWorkspaceKinds[4];
      workspaceKinds.applyNameFilter(targetWorkspaceKind.name);

      workspaceKinds.assertWorkspaceKindCount(1);
      workspaceKinds.assertWorkspaceKindRowName(0, targetWorkspaceKind.name);
      workspaceKinds.assertPaginationRange({ firstItem: 1, lastItem: 1, totalItems: 1 });
    });

    it('should update pagination count when filtering', () => {
      const { mockWorkspaceKinds } = setupWorkspaceKinds(11);

      visitWorkspaceKinds();

      // Navigate to page 2
      workspaceKinds.goToNextPage();
      workspaceKinds.assertWorkspaceKindCount(1);
      workspaceKinds.assertWorkspaceKindRowName(0, mockWorkspaceKinds[10].name);

      const targetWorkspaceKind = mockWorkspaceKinds[0];
      workspaceKinds.applyNameFilter(targetWorkspaceKind.name);

      workspaceKinds.assertWorkspaceKindCount(1);
      workspaceKinds.assertWorkspaceKindRowName(0, targetWorkspaceKind.name);
      workspaceKinds.assertPaginationRange({ firstItem: 1, lastItem: 1, totalItems: 1 });
    });

    it('should show correct pagination range when filter returns multiple results', () => {
      setupWorkspaceKinds(25);

      visitWorkspaceKinds();

      workspaceKinds.assertWorkspaceKindCount(DEFAULT_PAGE_SIZE);
      workspaceKinds.assertPaginationRange({ firstItem: 1, lastItem: 10, totalItems: 25 });

      workspaceKinds.applyNameFilter('workspace-kind-1');

      workspaceKinds.assertWorkspaceKindCount(DEFAULT_PAGE_SIZE);
      workspaceKinds.assertWorkspaceKindRowName(0, 'workspace-kind-1');
      workspaceKinds.assertWorkspaceKindRowName(9, 'workspace-kind-18');
      workspaceKinds.assertPaginationRange({ firstItem: 1, lastItem: 10, totalItems: 11 });
    });

    it('should change number of rows when page size is changed', () => {
      const { mockWorkspaceKinds } = setupWorkspaceKinds(25);

      visitWorkspaceKinds();

      workspaceKinds.assertWorkspaceKindCount(DEFAULT_PAGE_SIZE);
      workspaceKinds.assertPaginationRange({ firstItem: 1, lastItem: 10, totalItems: 25 });

      workspaceKinds.selectPerPage(20);

      workspaceKinds.assertWorkspaceKindCount(20);
      workspaceKinds.assertWorkspaceKindRowName(0, mockWorkspaceKinds[0].name);
      workspaceKinds.assertWorkspaceKindRowName(19, mockWorkspaceKinds[19].name);
      workspaceKinds.assertPaginationRange({ firstItem: 1, lastItem: 20, totalItems: 25 });

      workspaceKinds.selectPerPage(50);

      workspaceKinds.assertWorkspaceKindCount(25);
      workspaceKinds.assertWorkspaceKindRowName(0, mockWorkspaceKinds[0].name);
      workspaceKinds.assertWorkspaceKindRowName(24, mockWorkspaceKinds[24].name);
      workspaceKinds.assertPaginationRange({ firstItem: 1, lastItem: 25, totalItems: 25 });
    });

    it('should show empty state when filter returns no results', () => {
      setupWorkspaceKinds(10);

      visitWorkspaceKinds();

      workspaceKinds.assertWorkspaceKindCount(DEFAULT_PAGE_SIZE);

      workspaceKinds.applyNameFilter('nonexistent-workspace-kind');

      workspaceKinds.assertWorkspaceKindCount(0);
      workspaceKinds.assertEmptyStateVisible();
    });
  });

  describe('Actions', () => {
    const TEST_WORKSPACEKIND_NAME = 'test-workspace-kind';

    const setupWorkspaceKindActionTest = (
      workspaceKindName: string,
      deprecated = false,
      listValues?: ReturnType<typeof buildMockListValuesData>,
    ): WorkspacekindsWorkspaceKindListItem => {
      const mockWorkspaceKind = buildMockWorkspaceKind({
        name: workspaceKindName,
        displayName: workspaceKindName,
        deprecated,
      });

      const mockNamespace = buildMockNamespace({ name: DEFAULT_NAMESPACE });

      cy.interceptApi(
        'GET /api/:apiVersion/namespaces',
        { path: { apiVersion: NOTEBOOKS_API_VERSION } },
        mockModArchResponse([mockNamespace]),
      ).as('getNamespaces');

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

      interceptListValues(mockWorkspaceKind, listValues ? { listValues } : {});

      visitWorkspaceKinds();

      return mockWorkspaceKind;
    };

    describe('View Details', () => {
      it('should open workspace kind details drawer from actions menu', () => {
        setupWorkspaceKindActionTest(TEST_WORKSPACEKIND_NAME);

        workspaceKinds
          .findAction({ action: 'view-details', workspaceKindName: TEST_WORKSPACEKIND_NAME })
          .click();

        workspaceKindDetailsDrawer.shouldBeVisible();
      });

      it('should close workspace kind details drawer', () => {
        setupWorkspaceKindActionTest(TEST_WORKSPACEKIND_NAME);

        workspaceKinds
          .findAction({ action: 'view-details', workspaceKindName: TEST_WORKSPACEKIND_NAME })
          .click();

        workspaceKindDetailsDrawer.shouldBeVisible();
        workspaceKindDetailsDrawer.findCloseButton().click();
        workspaceKindDetailsDrawer.shouldNotExist();
      });

      it('should load image and pod config details from list values once when opening the drawer', () => {
        const baseListValues = buildMockListValuesData();

        const image = {
          ...baseListValues.imageConfig.values![0],
          id: 'resolved-image',
          displayName: 'Resolved Image',
          clusterMetrics: {
            workspacesCount: 7,
          },
        };

        const podConfig = {
          ...baseListValues.podConfig.values![0],
          id: 'resolved-pod-config',
          displayName: 'Resolved Pod Config',
          clusterMetrics: {
            workspacesCount: 4,
          },
        };

        const listValues = buildMockListValuesData({
          imageConfig: {
            default: image.id,
            values: [image],
          },
          podConfig: {
            default: podConfig.id,
            values: [podConfig],
          },
        });

        const mockWorkspaceKind = setupWorkspaceKindActionTest(
          TEST_WORKSPACEKIND_NAME,
          false,
          listValues,
        );

        const listValuesAlias: `@${string}` = `@listValues-${mockWorkspaceKind.name}`;

        // Listing WorkspaceKinds must not eagerly resolve per-kind options.
        cy.get(`${listValuesAlias}.all`).should('have.length', 0);

        workspaceKinds
          .findAction({
            action: 'view-details',
            workspaceKindName: mockWorkspaceKind.name,
          })
          .click();

        workspaceKindDetailsDrawer.shouldBeVisible();

        cy.wait(listValuesAlias);

        // Opening one drawer resolves its options exactly once.
        cy.get(`${listValuesAlias}.all`).should('have.length', 1);

        workspaceKindDetailsDrawer.clickImagesTab();
        workspaceKindDetailsDrawer.assertImageRow({
          id: image.id,
          displayName: image.displayName,
          workspaceCount: 7,
        });

        workspaceKindDetailsDrawer.clickPodConfigsTab();
        workspaceKindDetailsDrawer.assertPodConfigRow({
          id: podConfig.id,
          displayName: podConfig.displayName,
          workspaceCount: 4,
        });

        // Both tabs reuse the response fetched by the parent details component.
        workspaceKindDetailsDrawer.clickImagesTab();
        workspaceKindDetailsDrawer.clickPodConfigsTab();

        cy.get(`${listValuesAlias}.all`).should('have.length', 1);
      });

      it('should keep overview usable and show loading states while list values are pending', () => {
        const listValues = buildMockListValuesData();
        const mockWorkspaceKind = setupWorkspaceKindActionTest(TEST_WORKSPACEKIND_NAME);

        let resolveListValues: (() => void) | undefined;

        cy.intercept(
          'POST',
          `**/workspacekinds/${mockWorkspaceKind.name}/podtemplate/options/listvalues`,
          (req) =>
            new Promise<void>((resolve) => {
              resolveListValues = () => {
                req.reply({ data: listValues });
                resolve();
              };
            }),
        ).as('pendingListValues');

        workspaceKinds
          .findAction({
            action: 'view-details',
            workspaceKindName: mockWorkspaceKind.name,
          })
          .click();

        workspaceKindDetailsDrawer.shouldBeVisible();
        workspaceKindDetailsDrawer.assertOverviewVisible(mockWorkspaceKind.name);

        workspaceKindDetailsDrawer.clickImagesTab();
        workspaceKindDetailsDrawer.assertImagesLoading();

        workspaceKindDetailsDrawer.clickPodConfigsTab();
        workspaceKindDetailsDrawer.assertPodConfigsLoading();

        workspaceKindDetailsDrawer.clickOverviewTab();
        workspaceKindDetailsDrawer.assertOverviewVisible(mockWorkspaceKind.name);

        cy.then(() => {
          expect(resolveListValues).to.be.a('function');
          resolveListValues?.();
        });

        cy.wait('@pendingListValues');
      });

      it('should keep overview usable and show errors when list values fail', () => {
        const mockWorkspaceKind = setupWorkspaceKindActionTest(TEST_WORKSPACEKIND_NAME);

        cy.intercept(
          'POST',
          `**/workspacekinds/${mockWorkspaceKind.name}/podtemplate/options/listvalues`,
          {
            statusCode: 500,
            body: {
              error: {
                code: '500',
                message: 'Failed to resolve workspace kind options',
              },
            },
          },
        ).as('failedListValues');

        workspaceKinds
          .findAction({
            action: 'view-details',
            workspaceKindName: mockWorkspaceKind.name,
          })
          .click();

        workspaceKindDetailsDrawer.shouldBeVisible();
        cy.wait('@failedListValues');

        workspaceKindDetailsDrawer.assertOverviewVisible(mockWorkspaceKind.name);

        workspaceKindDetailsDrawer.clickImagesTab();
        workspaceKindDetailsDrawer.assertImagesLoadError();

        workspaceKindDetailsDrawer.clickPodConfigsTab();
        workspaceKindDetailsDrawer.assertPodConfigsLoadError();

        workspaceKindDetailsDrawer.clickOverviewTab();
        workspaceKindDetailsDrawer.assertOverviewVisible(mockWorkspaceKind.name);
      });

      it('should update drawer content when switching between workspace kinds', () => {
        const workspaceKind1 = buildMockWorkspaceKind({
          name: 'workspacekind1',
          displayName: 'Workspace Kind 1',
        });
        const workspaceKind2 = buildMockWorkspaceKind({
          name: 'workspacekind2',
          displayName: 'Workspace Kind 2',
        });

        const mockNamespace = buildMockNamespace({ name: DEFAULT_NAMESPACE });

        cy.interceptApi(
          'GET /api/:apiVersion/namespaces',
          { path: { apiVersion: NOTEBOOKS_API_VERSION } },
          mockModArchResponse([mockNamespace]),
        ).as('getNamespaces');

        cy.interceptApi(
          'GET /api/:apiVersion/workspacekinds',
          { path: { apiVersion: NOTEBOOKS_API_VERSION } },
          mockModArchResponse([workspaceKind1, workspaceKind2]),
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

        interceptListValues(workspaceKind1);
        interceptListValues(workspaceKind2);

        visitWorkspaceKinds();

        // Open first workspace kind details
        workspaceKinds
          .findAction({ action: 'view-details', workspaceKindName: workspaceKind1.name })
          .click();
        workspaceKindDetailsDrawer.shouldBeVisible();
        workspaceKindDetailsDrawer.findCloseButton().click();

        // Open second workspace kind details
        workspaceKinds
          .findAction({ action: 'view-details', workspaceKindName: workspaceKind2.name })
          .click();
        workspaceKindDetailsDrawer.shouldBeVisible();
      });
    });

    describe('Edit', () => {
      it('should navigate to edit workspace kind page from actions menu', () => {
        setupWorkspaceKindActionTest(TEST_WORKSPACEKIND_NAME);

        workspaceKinds
          .findAction({ action: 'edit-workspace-kind', workspaceKindName: TEST_WORKSPACEKIND_NAME })
          .click();

        editWorkspaceKind.verifyPageURL(TEST_WORKSPACEKIND_NAME);
      });
    });

    describe('Delete', () => {
      const setupDeleteTest = (workspaceKindName: string) => {
        setupWorkspaceKindActionTest(workspaceKindName);

        cy.interceptApi(
          'DELETE /api/:apiVersion/workspacekinds/:kind',
          { path: { apiVersion: NOTEBOOKS_API_VERSION, kind: workspaceKindName } },
          undefined,
        ).as('deleteWorkspaceKind');
      };

      it('should open delete modal from actions menu', () => {
        setupDeleteTest(TEST_WORKSPACEKIND_NAME);

        workspaceKinds
          .findAction({
            action: 'delete-workspace-kind',
            workspaceKindName: TEST_WORKSPACEKIND_NAME,
          })
          .click();

        deleteModal.assertModalExists();
      });

      it('should successfully delete a workspace kind with correct confirmation', () => {
        setupDeleteTest(TEST_WORKSPACEKIND_NAME);

        workspaceKinds
          .findAction({
            action: 'delete-workspace-kind',
            workspaceKindName: TEST_WORKSPACEKIND_NAME,
          })
          .click();

        deleteModal.findConfirmationInput().type(TEST_WORKSPACEKIND_NAME);
        deleteModal.findSubmitButton().click();

        cy.wait('@deleteWorkspaceKind').then((interception) => {
          expect(interception.response?.statusCode).to.be.equal(200);
        });

        deleteModal.assertModalNotExists();
      });

      it('should cancel workspace kind deletion when cancel button is clicked', () => {
        setupDeleteTest(TEST_WORKSPACEKIND_NAME);

        workspaceKinds
          .findAction({
            action: 'delete-workspace-kind',
            workspaceKindName: TEST_WORKSPACEKIND_NAME,
          })
          .click();

        deleteModal.findCancelButton().click();
        deleteModal.assertModalNotExists();
        cy.get('@deleteWorkspaceKind.all').should('have.length', 0);
      });

      it('should disable delete button when confirmation input is incorrect', () => {
        setupDeleteTest(TEST_WORKSPACEKIND_NAME);

        workspaceKinds
          .findAction({
            action: 'delete-workspace-kind',
            workspaceKindName: TEST_WORKSPACEKIND_NAME,
          })
          .click();

        deleteModal.findConfirmationInput().type('wrong-name');
        deleteModal.assertSubmitButtonDisabled();
      });

      it('should enable delete button after correcting confirmation input', () => {
        setupDeleteTest(TEST_WORKSPACEKIND_NAME);

        workspaceKinds
          .findAction({
            action: 'delete-workspace-kind',
            workspaceKindName: TEST_WORKSPACEKIND_NAME,
          })
          .click();

        deleteModal.findConfirmationInput().type('wrong-name');
        deleteModal.assertSubmitButtonDisabled();

        deleteModal.findConfirmationInput().clear().type(TEST_WORKSPACEKIND_NAME);
        deleteModal.assertSubmitButtonEnabled();
      });

      it('should display error when delete fails', () => {
        setupWorkspaceKindActionTest(TEST_WORKSPACEKIND_NAME);

        cy.interceptApi(
          'DELETE /api/:apiVersion/workspacekinds/:kind',
          { path: { apiVersion: NOTEBOOKS_API_VERSION, kind: TEST_WORKSPACEKIND_NAME } },
          {
            error: {
              code: '500',
              message: 'Internal server error',
            },
          },
        ).as('deleteWorkspaceKindError');

        workspaceKinds
          .findAction({
            action: 'delete-workspace-kind',
            workspaceKindName: TEST_WORKSPACEKIND_NAME,
          })
          .click();

        deleteModal.findConfirmationInput().type(TEST_WORKSPACEKIND_NAME);
        deleteModal.findSubmitButton().click();

        cy.wait('@deleteWorkspaceKindError');

        deleteModal.assertModalExists();
        deleteModal.findErrorAlert().should('exist');
      });
    });
  });
});
