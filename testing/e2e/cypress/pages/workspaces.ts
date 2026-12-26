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

  /** Opens the edit wizard for a Workspace through its kebab menu. */
  clickEdit(name: string): void {
    this.findRow(name)
      .findByRole('button', { name: /kebab toggle/i })
      .click();
    cy.findByTestId('action-edit').click();
  }
}

export const workspacesPage = new WorkspacesPage();
