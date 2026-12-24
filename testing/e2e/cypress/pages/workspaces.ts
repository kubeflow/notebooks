import { environment } from '../support/browser/environment';

/** The Workspaces list (`/workspaces`). */
class WorkspacesPage {
  /** Opens the list for `namespace` (default: the suite's namespace). */
  visit({ namespace = environment.namespace }: { namespace?: string } = {}): void {
    cy.visit('/workspaces');
    this.selectNamespace(namespace);
  }

  findNamespaceSelect(): Cypress.Chainable<JQuery<HTMLElement>> {
    return cy.findByTestId('namespace-select-toggle');
  }

  selectNamespace(namespace: string): void {
    this.findNamespaceSelect().click();
    cy.findByRole('option', { name: namespace }).click();
    this.findNamespaceSelect().should('contain.text', namespace);
  }

  findCreateButton(): Cypress.Chainable<JQuery<HTMLElement>> {
    return cy.findByTestId('create-workspace-button');
  }

  clickCreate(): void {
    this.findCreateButton().click();
  }

  findTable(): Cypress.Chainable<JQuery<HTMLElement>> {
    return cy.findByTestId('workspaces-table');
  }

  /** The row for the Workspace whose `metadata.name` is `name` (not its display name). */
  findRow(name: string): Cypress.Chainable<JQuery<HTMLElement>> {
    // No escaping needed: Workspace names are DNS-1123 labels.
    return this.findTable().find(`tr[data-resource-name="${name}"]`);
  }

  findState(name: string): Cypress.Chainable<JQuery<HTMLElement>> {
    return this.findRow(name).findByTestId('state-label');
  }

  findStopButton(name: string): Cypress.Chainable<JQuery<HTMLElement>> {
    return this.findRow(name).findByRole('button', { name: 'stop workspace' });
  }

  findStartButton(name: string): Cypress.Chainable<JQuery<HTMLElement>> {
    return this.findRow(name).findByRole('button', { name: 'start workspace' });
  }

  findStopModal(): Cypress.Chainable<JQuery<HTMLElement>> {
    return cy.findByTestId('stop-modal');
  }

  /** Stops a running Workspace through its row button and confirmation modal. */
  stopWorkspace(name: string): void {
    this.findStopButton(name).click();
    this.findStopModal().within(() => {
      cy.findByTestId('stop-button').click();
    });
    this.findStopModal().should('not.exist');
  }

  findStartModal(): Cypress.Chainable<JQuery<HTMLElement>> {
    return cy.findByTestId('start-modal');
  }

  /** Starts a paused Workspace through its row button and confirmation modal. */
  startWorkspace(name: string): void {
    this.findStartButton(name).click();
    this.findStartModal().within(() => {
      cy.findByTestId('start-button').click();
    });
    this.findStartModal().should('not.exist');
  }

  findDeleteModal(): Cypress.Chainable<JQuery<HTMLElement>> {
    return cy.findByTestId('delete-modal');
  }

  /** Deletes a Workspace through its kebab menu and type-the-name confirmation modal. */
  deleteWorkspace(name: string): void {
    this.findRow(name)
      .findByRole('button', { name: /kebab toggle/i })
      .click();
    cy.findByTestId('action-delete').click();
    this.findDeleteModal().within(() => {
      cy.findByTestId('delete-modal-input').type(name);
      cy.findByTestId('delete-button').should('be.enabled').click();
    });
    this.findDeleteModal().should('not.exist');
  }
}

export const workspacesPage = new WorkspacesPage();
