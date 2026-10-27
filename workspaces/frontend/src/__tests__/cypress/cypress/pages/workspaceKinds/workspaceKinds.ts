class WorkspaceKinds {
  readonly WORKSPACE_KINDS_ROUTE = '/workspacekinds';

  visit() {
    cy.visit(this.WORKSPACE_KINDS_ROUTE);
    this.wait();
  }

  findPageTitle() {
    return cy.findByTestId('app-page-title').should('exist').and('contain', 'Workspace kinds');
  }

  verifyPageURL() {
    return cy.verifyRelativeURL(this.WORKSPACE_KINDS_ROUTE);
  }

  private wait() {
    this.findPageTitle();
    cy.testA11y();
  }

  findWorkspaceKindsTable() {
    return cy.findByTestId('workspace-kinds-table');
  }

  findWorkspaceKindsTableRows() {
    return this.findWorkspaceKindsTable().find('tbody tr[data-testid^="workspace-kind-row-"]');
  }

  findWorkspaceKindTableRow(workspaceKindName: string) {
    return this.findWorkspaceKindsTableRows().filter(`:contains("${workspaceKindName}")`).first();
  }

  findColumnHeader(columnName: string) {
    return cy.get('th').contains(columnName);
  }

  findEmptyState() {
    return cy.findByTestId('empty-state');
  }

  assertWorkspaceKindRowName(index: number, name: string) {
    return cy
      .findByTestId(`workspace-kind-row-${index}`)
      .findByTestId('workspace-kind-name')
      .should('have.text', name);
  }

  assertWorkspaceKindRowDescription(index: number, description: string) {
    return cy
      .findByTestId(`workspace-kind-row-${index}`)
      .findByTestId('workspace-kind-description')
      .invoke('text')
      .then((text) => {
        // Handle truncated descriptions with ellipsis
        expect(text).to.satisfy((actualText: string) => {
          return (
            actualText === description || description.startsWith(actualText.replace('...', ''))
          );
        });
      });
  }

  assertWorkspaceKindRowStatus(index: number, status: 'Active' | 'Deprecated') {
    return cy
      .findByTestId(`workspace-kind-row-${index}`)
      .findByTestId('status-label')
      .should('have.text', status);
  }

  assertWorkspaceKindRowWorkspaceCount(index: number, count: number) {
    return cy
      .findByTestId(`workspace-kind-row-${index}`)
      .findByTestId('workspace-kind-workspace-count')
      .should('have.text', `${count} Workspaces`);
  }

  assertWorkspaceCountErrorPopoverExists(index: number) {
    return cy
      .findByTestId(`workspace-kind-row-${index}`)
      .findByTestId('workspace-kind-workspace-count')
      .find('.pf-v6-c-button')
      .find('svg')
      .should('exist');
  }

  applyNameFilter(value: string) {
    cy.findByTestId('filter-dropdown').click();
    cy.findByTestId('filter-dropdown-name').click();
    cy.findByTestId('filter-name-input').clear();
    cy.findByTestId('filter-name-input').type(value);
  }

  applyDescriptionFilter(value: string) {
    cy.findByTestId('filter-dropdown').click();
    cy.findByTestId('filter-dropdown-description').click();
    cy.findByTestId('filter-description-input').clear();
    cy.findByTestId('filter-description-input').type(value);
  }

  applyStatusFilter(status: 'Active' | 'Deprecated') {
    cy.findByTestId('filter-dropdown').click();
    cy.findByTestId('filter-dropdown-status').click();
    cy.findByTestId('filter-status-dropdown').click();
    const testId = status === 'Active' ? 'filter-status-active' : 'filter-status-deprecated';
    cy.findByTestId(testId).click();
  }

  removeFilter(filterName: string) {
    cy.get('.pf-v6-c-label-group')
      .filter(`:contains("${filterName}")`)
      .first()
      .find('.pf-v6-c-label__actions button')
      .first()
      .click();
  }

  clearAllFilters() {
    cy.contains('button', 'Clear all filters').click();
  }

  findFilterDropdown() {
    return cy.findByTestId('filter-dropdown');
  }

  findFilterDropdownOption(key: string) {
    return cy.findByTestId(`filter-dropdown-${key}`);
  }

  assertFilterDropdownOptionsExist(options: string[]) {
    this.findFilterDropdown().click();
    options.forEach((option) => {
      this.findFilterDropdownOption(option).should('exist');
    });
    this.findFilterDropdown().click();
  }

  findFilterChip(value: string) {
    return cy.get('.pf-v6-c-label').filter(`:contains("${value}")`).first();
  }

  removeFilterByChipValue(value: string) {
    this.findFilterChip(value)
      .find('button[aria-label="close"], button[aria-label="Close"]')
      .first()
      .click();
  }

  findFilterInput(key: string) {
    return cy.findByTestId(`filter-${key}-input`);
  }

  assertFilterInputValue(key: string, value: string) {
    this.findFilterInput(key).should('have.value', value);
  }

  openWorkspaceKindActionDropdown(workspaceKindName: string) {
    this.findWorkspaceKindTableRow(workspaceKindName)
      .findByTestId('action-column')
      .find('button')
      .click();
  }

  findAction(args: {
    action: 'view-details' | 'edit-workspace-kind' | 'delete-workspace-kind';
    workspaceKindName: string;
  }) {
    this.openWorkspaceKindActionDropdown(args.workspaceKindName);
    return cy.findByTestId(`action-${args.action}`);
  }

  findCreateWorkspaceKindButton() {
    return cy.findByTestId('create-workspace-kind-button');
  }

  assertWorkspaceKindCount(count: number) {
    this.findWorkspaceKindsTableRows().should('have.length', count);
  }

  assertEmptyStateVisible() {
    this.findEmptyState().should('exist');
  }

  findPagination() {
    return cy.findByTestId('workspace-kinds-pagination');
  }

  goToNextPage() {
    return this.findPagination().find('button[aria-label*="Go to next page"]').click();
  }

  goToPreviousPage() {
    return this.findPagination().find('button[aria-label*="Go to previous page"]').click();
  }

  selectPerPage(perPage: number) {
    this.findPagination().find('.pf-v6-c-menu-toggle').first().click({ force: true });
    return cy.get('.pf-v6-c-menu__item').contains(`${perPage}`).click({ force: true });
  }

  assertPaginationExists() {
    this.findPagination().should('exist');
  }

  assertPrevNextDisabled() {
    this.findPagination().find('button[aria-label*="Go to previous page"]').should('be.disabled');
    this.findPagination().find('button[aria-label*="Go to next page"]').should('be.disabled');
  }

  assertPaginationRange(args: { firstItem: number; lastItem: number; totalItems: number }) {
    this.findPagination().should(
      'contain.text',
      `${args.firstItem} - ${args.lastItem} of ${args.totalItems}`,
    );
  }
}

class WorkspaceKindDetailsDrawer {
  assertImageRow(args: { id: string; displayName: string; workspaceCount: number }) {
    this.findImageRows().should('have.length', 1);
    return this.findImageRow(args.id)
      .should('contain.text', args.displayName)
      .and('contain.text', `${args.workspaceCount} Workspaces`);
  }

  assertPodConfigRow(args: { id: string; displayName: string; workspaceCount: number }) {
    this.findPodConfigRows().should('have.length', 1);
    return this.findPodConfigRow(args.id)
      .should('contain.text', args.displayName)
      .and('contain.text', `${args.workspaceCount} Workspaces`);
  }

  assertImagesLoading() {
    return this.findImagesContent().findByTestId('details-loading-spinner').should('be.visible');
  }

  assertImagesLoadError() {
    return this.findImagesContent()
      .findByTestId('details-loading-error')
      .should('be.visible')
      .and('contain.text', 'Failed to load details');
  }

  assertOverviewVisible(workspaceKindName: string) {
    return this.findOverviewContent()
      .should('be.visible')
      .and('contain.text', 'Name')
      .and('contain.text', workspaceKindName);
  }

  assertPodConfigsLoading() {
    return this.findPodConfigsContent()
      .findByTestId('details-loading-spinner')
      .should('be.visible');
  }

  assertPodConfigsLoadError() {
    return this.findPodConfigsContent()
      .findByTestId('details-loading-error')
      .should('be.visible')
      .and('contain.text', 'Failed to load details');
  }

  clickOverviewTab() {
    return this.findOverviewTab().click();
  }

  clickImagesTab() {
    return this.findImagesTab().click();
  }

  clickPodConfigsTab() {
    return this.findPodConfigsTab().click();
  }

  find() {
    return cy.findByTestId('workspaceDetails');
  }

  findCloseButton() {
    return cy.findByTestId('workspace-kind-details-close');
  }

  findImageRow(id: string) {
    return this.find().findByTestId(`workspace-kind-details-image-row-${id}`);
  }

  findImageRows() {
    return this.findImagesTable().findAllByTestId(/^workspace-kind-details-image-row-/);
  }

  findImagesContent() {
    return this.find().findByTestId('workspace-kind-details-images-content');
  }

  findImagesTable() {
    return this.find().findByTestId('workspace-kind-details-image-table');
  }

  findOverviewContent() {
    return this.find().findByTestId('workspace-kind-details-overview-content');
  }

  findPodConfigRow(id: string) {
    return this.find().findByTestId(`workspace-kind-details-podConfig-row-${id}`);
  }

  findPodConfigRows() {
    return this.findPodConfigsTable().findAllByTestId(/^workspace-kind-details-podConfig-row-/);
  }

  findPodConfigsContent() {
    return this.find().findByTestId('workspace-kind-details-pod-configs-content');
  }

  findPodConfigsTable() {
    return this.find().findByTestId('workspace-kind-details-podConfig-table');
  }

  findTitle() {
    return cy.findByTestId('workspace-kind-details-title');
  }

  findOverviewTab() {
    return cy.findByTestId('overview-tab');
  }

  findImagesTab() {
    return cy.findByTestId('images-tab');
  }

  findPodConfigsTab() {
    return cy.findByTestId('pod-configs-tab');
  }

  findNamespacesTab() {
    return cy.findByTestId('namespaces-tab');
  }

  shouldBeVisible() {
    return this.find().should('be.visible');
  }

  shouldNotExist() {
    return this.find().should('not.exist');
  }
}

class DeleteModal {
  find() {
    return cy.findByTestId('delete-modal');
  }

  findConfirmationInput() {
    return this.find().findByTestId('delete-modal-input');
  }

  findSubmitButton() {
    return this.find().findByTestId('delete-button');
  }

  findCancelButton() {
    return this.find().findByTestId('cancel-button');
  }

  assertModalExists() {
    this.find().should('exist');
  }

  assertModalNotExists() {
    this.find().should('not.exist');
  }

  assertSubmitButtonDisabled() {
    this.findSubmitButton().should('be.disabled');
  }

  assertSubmitButtonEnabled() {
    this.findSubmitButton().should('not.be.disabled');
  }

  findErrorAlert() {
    return this.find().findByTestId('delete-modal-error');
  }

  assertErrorAlertContainsMessage(message: string) {
    this.find().findByTestId('delete-modal-error-message').should('have.text', message);
  }
}

export const workspaceKinds = new WorkspaceKinds();
export const workspaceKindDetailsDrawer = new WorkspaceKindDetailsDrawer();
export const deleteModal = new DeleteModal();
