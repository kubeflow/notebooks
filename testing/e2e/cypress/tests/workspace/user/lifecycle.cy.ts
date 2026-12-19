import { workspace, WorkspaceState } from '../../../models/workspace';
import { workspacesPage } from '../../../pages/workspaces';

describe('Workspace: user stops and starts a Workspace', () => {
  it('stops a running Workspace and starts it again', () => {
    const ws = workspace.create();
    workspace.waitForState(ws.name, WorkspaceState.Running);

    workspacesPage.visit();
    workspacesPage.findState(ws.name).should('contain.text', WorkspaceState.Running);

    workspacesPage.stopWorkspace(ws.name);
    workspace.waitForState(ws.name, WorkspaceState.Paused).then((pausedWs) => {
      expect(pausedWs.spec.paused).to.equal(true);
    });
    workspacesPage.findState(ws.name).should('contain.text', WorkspaceState.Paused);
    workspacesPage.findStartButton(ws.name).should('be.visible');

    workspacesPage.startWorkspace(ws.name);
    workspace.waitForState(ws.name, WorkspaceState.Running).then((runningWs) => {
      expect(runningWs.spec.paused).to.equal(false);
    });
    workspacesPage.findState(ws.name).should('contain.text', WorkspaceState.Running);
    workspacesPage.findStopButton(ws.name).should('be.visible');
  });
});
