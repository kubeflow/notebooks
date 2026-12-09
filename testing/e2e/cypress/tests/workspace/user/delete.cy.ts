import { workspace } from '../../../models/workspace';
import { workspacesPage } from '../../../pages/workspaces';

describe('Workspace: user deletes a Workspace', () => {
  it('deletes an existing Workspace from the list', () => {
    const ws = workspace.create();

    workspacesPage.visit();
    workspacesPage.deleteWorkspace(ws.name);

    workspacesPage.findRow(ws.name).should('not.exist');
    workspace.waitForDeletion(ws.name);
  });
});
