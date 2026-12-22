import { WorkspaceForm } from '~/__tests__/cypress/cypress/pages/workspaces/workspaceForm';
import { volumesAttachModal } from '~/__tests__/cypress/cypress/pages/workspaces/volumesManagement';

class CreateWorkspace extends WorkspaceForm {
  readonly CREATE_WORKSPACE_ROUTE = '/workspaces/create';

  visit(): void {
    cy.visit(this.CREATE_WORKSPACE_ROUTE);
    this.wait();
  }

  verifyPageURL(): Cypress.Chainable<string> {
    return cy.verifyRelativeURL(this.CREATE_WORKSPACE_ROUTE);
  }

  private wait(): void {
    this.findProgressStepper().should('exist');
    cy.testA11y();
  }

  findCreateButton(): Cypress.Chainable<JQuery<HTMLElement>> {
    return this.findSubmitButton();
  }

  clickCreate(): Cypress.Chainable<JQuery<HTMLElement>> {
    return this.clickSubmit();
  }

  assertCreateButtonExists(): Cypress.Chainable<JQuery<HTMLElement>> {
    return this.assertSubmitButtonExists();
  }

  assertCreateButtonEnabled(): Cypress.Chainable<JQuery<HTMLElement>> {
    return this.assertSubmitButtonEnabled();
  }

  assertCreateButtonDisabled(): Cypress.Chainable<JQuery<HTMLElement>> {
    return this.assertSubmitButtonDisabled();
  }

  findErrorAlert() {
    return cy.findByTestId('workspace-form-error');
  }

  assertErrorAlertContainsMessage(message: string) {
    cy.findByTestId('workspace-form-error-message').should('have.text', message);
  }

  findKindFilterInput() {
    return cy.findByTestId('kind-filter-name-input');
  }

  typeKindFilter(value: string) {
    return this.findKindFilterInput().clear().type(value);
  }

  clearKindFilter() {
    return this.findKindFilterInput().clear();
  }

  findKindFilterToolbar() {
    return cy.findByTestId('kind-filter-toolbar');
  }

  findImageFilterInput() {
    return cy.findByTestId('image-filter-name-input');
  }

  typeImageFilter(value: string) {
    return this.findImageFilterInput().clear().type(value);
  }

  clearImageFilter() {
    return this.findImageFilterInput().clear();
  }

  findImageFilterToolbar() {
    return cy.findByTestId('image-filter-toolbar');
  }

  findExtraFilterHelpButton(label: string) {
    return cy.findByTestId(`about-${label}-button`);
  }

  findExtraFilterTooltip(label: string) {
    return cy.findByTestId(`extra-${label}-filter-tooltip`);
  }

  hoverExtraFilterHelp(label: string) {
    return this.findExtraFilterHelpButton(label).trigger('mouseenter');
  }

  leaveExtraFilterHelp(label: string) {
    return this.findExtraFilterHelpButton(label).trigger('mouseleave');
  }

  focusExtraFilterHelp(label: string) {
    return this.findExtraFilterHelpButton(label).focus();
  }

  blurExtraFilterHelp(label: string) {
    return this.findExtraFilterHelpButton(label).blur();
  }

  clickExtraFilterHelp(label: string) {
    return this.findExtraFilterHelpButton(label).click();
  }

  assertExtraFilterTooltipVisible(label: string, text: string) {
    return this.findExtraFilterTooltip(label).should('be.visible').and('have.text', text);
  }

  assertExtraFilterTooltipHidden(label: string) {
    return this.findExtraFilterTooltip(label).should('not.exist');
  }

  findPodConfigFilterInput() {
    return cy.findByTestId('pod-config-filter-name-input');
  }

  typePodConfigFilter(value: string) {
    return this.findPodConfigFilterInput().clear().type(value);
  }

  clearPodConfigFilter() {
    return this.findPodConfigFilterInput().clear();
  }

  findPodConfigFilterToolbar() {
    return cy.findByTestId('pod-config-filter-toolbar');
  }

  assertCardVisible(cardId: string) {
    return cy.get(`#${cardId.replace(/ /g, '-')}`).should('be.visible');
  }

  assertCardNotVisible(cardId: string) {
    return cy.get(`#${cardId.replace(/ /g, '-')}`).should('not.exist');
  }

  findClearAllFiltersButton() {
    return cy.contains('button', 'Clear all filters');
  }

  clickClearAllFilters() {
    return this.findClearAllFiltersButton().click();
  }

  attachHomeVolume(pvcName: string): void {
    // A default volume is offered when a storage class is usable; remove it first.
    cy.get('body').then(($body) => {
      if ($body.find('[data-testid="remove-home-volume"]').length) {
        cy.findByTestId('remove-home-volume').click();
      }
    });
    cy.findByTestId('attach-existing-volume-button').click();
    volumesAttachModal.selectPVC(pvcName);
    volumesAttachModal.clickAttach();
  }

  clickAttachExistingSecrets(): Cypress.Chainable<JQuery<HTMLElement>> {
    return cy.findByTestId('attach-existing-secrets-button').click();
  }

  clickAttachNewSecret(): Cypress.Chainable<JQuery<HTMLElement>> {
    return cy.findByTestId('attach-new-secret-button').click();
  }

  assertCardHasHiddenIndicator(cardId: string): Cypress.Chainable<JQuery<HTMLElement>> {
    const normalizedId = cardId.replace(/ /g, '-');
    cy.get(`#${normalizedId}`).should('have.class', 'workspace-option-card--hidden');
    return cy.get(`#${normalizedId}`).within(() => {
      cy.get('[data-testid*="hidden-icon"]').should('exist');
    });
  }

  assertCardHasRedirectIndicator(cardId: string): Cypress.Chainable<JQuery<HTMLElement>> {
    const normalizedId = cardId.replace(/ /g, '-');
    cy.get(`#${normalizedId}`).should('have.class', 'workspace-option-card--redirected');
    return cy.get(`#${normalizedId}`).within(() => {
      cy.get('[data-testid*="redirect-icon"]').should('exist');
    });
  }

  assertCardHasRestrictedIndicator(cardId: string): Cypress.Chainable<JQuery<HTMLElement>> {
    const normalizedId = cardId.replace(/ /g, '-');
    cy.get(`#${normalizedId}`).should('have.class', 'workspace-option-card--restricted');
    return cy.get(`#${normalizedId}`).within(() => {
      cy.get('[data-testid="restricted-icon"]').should('exist');
    });
  }

  assertCardHasBothIndicators(cardId: string): Cypress.Chainable<JQuery<HTMLElement>> {
    const normalizedId = cardId.replace(/ /g, '-');
    cy.get(`#${normalizedId}`)
      .should('have.class', 'workspace-option-card--hidden')
      .and('have.class', 'workspace-option-card--redirected');
    return cy.get(`#${normalizedId}`).within(() => {
      cy.get('[data-testid*="hidden-icon"]').should('exist');
      cy.get('[data-testid*="redirect-icon"]').should('exist');
    });
  }

  assertCardDoesNotHaveHiddenIndicator(cardId: string): Cypress.Chainable<JQuery<HTMLElement>> {
    return cy
      .get(`#${cardId.replace(/ /g, '-')}`)
      .should('not.have.class', 'workspace-option-card--hidden');
  }

  assertCardDoesNotHaveRedirectIndicator(cardId: string): Cypress.Chainable<JQuery<HTMLElement>> {
    return cy
      .get(`#${cardId.replace(/ /g, '-')}`)
      .should('not.have.class', 'workspace-option-card--redirected');
  }

  assertCardDoesNotHaveRestrictedIndicator(cardId: string): Cypress.Chainable<JQuery<HTMLElement>> {
    const normalizedId = cardId.replace(/ /g, '-');
    cy.get(`#${normalizedId}`).should('not.have.class', 'workspace-option-card--restricted');
    return cy.get(`#${normalizedId}`).within(() => {
      cy.get('[data-testid="restricted-icon"]').should('not.exist');
    });
  }

  findRestrictedIcon(cardId: string): Cypress.Chainable<JQuery<HTMLElement>> {
    return cy.get(`#${cardId.replace(/ /g, '-')}`).find('[data-testid="restricted-icon"]');
  }

  assertCardIsSelected(cardId: string): Cypress.Chainable<JQuery<HTMLElement>> {
    return cy.get(`#${cardId.replace(/ /g, '-')}`).should('have.class', 'pf-m-selected');
  }

  assertCardHasDefaultBadge(cardId: string): Cypress.Chainable<JQuery<HTMLElement>> {
    return cy.get(`#${cardId.replace(/ /g, '-')}`).within(() => {
      cy.contains('Default').should('be.visible');
    });
  }

  assertCardIsDisabled(cardId: string): Cypress.Chainable<JQuery<HTMLElement>> {
    return cy.get(`#${cardId.replace(/ /g, '-')}`).should('have.class', 'pf-m-disabled');
  }

  assertCardIsNotDisabled(cardId: string): Cypress.Chainable<JQuery<HTMLElement>> {
    return cy.get(`#${cardId.replace(/ /g, '-')}`).should('not.have.class', 'pf-m-disabled');
  }

  assertCardHasNoSelectableAction(cardId: string): Cypress.Chainable<JQuery<HTMLElement>> {
    return cy.get(`#${cardId.replace(/ /g, '-')}`).within(() => {
      cy.get('input[type="radio"]').should('not.exist');
    });
  }

  assertCardIsNotSelected(cardId: string): Cypress.Chainable<JQuery<HTMLElement>> {
    return cy.get(`#${cardId.replace(/ /g, '-')}`).should('not.have.class', 'pf-m-selected');
  }
}

export const createWorkspace = new CreateWorkspace();
