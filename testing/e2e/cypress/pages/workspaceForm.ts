/** The Workspace create/edit wizard (`/workspaces/create`). Reached via `workspacesPage.clickCreate()`. */
class WorkspaceFormPage {
  findNextButton(): Cypress.Chainable<JQuery<HTMLElement>> {
    return cy.findByTestId('next-button');
  }

  findSubmitButton(): Cypress.Chainable<JQuery<HTMLElement>> {
    return cy.findByTestId('submit-button');
  }

  findErrorAlert(): Cypress.Chainable<JQuery<HTMLElement>> {
    return cy.findByTestId('workspace-form-error');
  }

  clickNext(): void {
    this.findNextButton().should('not.be.disabled').click();
  }

  clickCreate(): void {
    this.findSubmitButton().should('not.be.disabled').click();
  }

  /** In edit mode the submit button reads "Save". */
  clickSave(): void {
    this.findSubmitButton().should('have.text', 'Save').and('not.be.disabled').click();
  }

  // Step 1: WorkspaceKind

  findKindCard(kindName: string): Cypress.Chainable<JQuery<HTMLElement>> {
    return cy.findByTestId(`kind-card-${kindName}`);
  }

  selectKind(kindName: string): void {
    this.findKindCard(kindName).click();
  }

  // Steps 2-3: image and pod config, chosen by option id (e.g. `environment.baseline.imageConfig`)

  findOptionCard(optionId: string): Cypress.Chainable<JQuery<HTMLElement>> {
    return cy.findByTestId(`option-card-header-${optionId.replace(/ /g, '-')}`);
  }

  selectImage(imageConfigId: string): void {
    this.findOptionCard(imageConfigId).click();
  }

  selectPodConfig(podConfigId: string): void {
    this.findOptionCard(podConfigId).click();
  }

  // Step 4: properties

  findDisplayNameInput(): Cypress.Chainable<JQuery<HTMLElement>> {
    return cy.findByTestId('workspace-display-name');
  }

  typeDisplayName(displayName: string): void {
    this.findDisplayNameInput().clear();
    this.findDisplayNameInput().type(displayName);
  }

  /** The Kubernetes name the UI generated from the display name (random suffix included). */
  findResourceNameValue(): Cypress.Chainable<JQuery<HTMLElement>> {
    return cy.findByTestId('workspace-resource-name-value');
  }

  attachHomeVolume(pvcName: string): void {
    cy.findByTestId('attach-existing-volume-button').click();
    cy.findByTestId('volumes-attach-modal').within(() => {
      cy.findByTestId('pvc-select-toggle').click();
    });
    // Options also render the PVC's label chips, so the accessible name is "<pvc> <labels...>".
    cy.findByRole('option', {
      name: (accessibleName) => accessibleName.split(' ')[0] === pvcName,
    }).click();
    cy.findByTestId('attach-pvc-button').click();
  }
}

export const workspaceFormPage = new WorkspaceFormPage();
