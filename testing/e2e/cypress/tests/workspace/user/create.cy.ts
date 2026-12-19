import { workspace, WorkspaceState } from '../../../models/workspace';
import { pvc } from '../../../models/pvc';
import { workspaceFormPage } from '../../../pages/workspaceForm';
import { workspacesPage } from '../../../pages/workspaces';
import { environment } from '../../../support/browser/environment';

describe('Workspace: user creates a Workspace', () => {
  it('creates a Workspace through the wizard', () => {
    const { baseline } = environment;
    const home = pvc.create();
    const displayName = 'My Analysis Workspace (E2E) 1';

    workspacesPage.visit();
    workspacesPage.clickCreate();

    workspaceFormPage.selectKind(baseline.workspaceKind);
    workspaceFormPage.clickNext();
    workspaceFormPage.selectImage(baseline.imageConfig);
    workspaceFormPage.clickNext();
    workspaceFormPage.selectPodConfig(baseline.podConfig);
    workspaceFormPage.clickNext();
    workspaceFormPage.typeDisplayName(displayName);

    // The UI generates the resource name; read it so the test can find the Workspace.
    workspaceFormPage
      .findResourceNameValue()
      .invoke('text')
      .then((name) => {
        // The UI creates it, so register it for cleanup ourselves (before the UI step).
        workspace.track(name);

        workspaceFormPage.attachHomeVolume(home.name);
        workspaceFormPage.clickNext();
        workspaceFormPage.clickCreate();

        workspacesPage.findRow(name).should('contain.text', displayName);
        workspace.waitForState(name, WorkspaceState.Running).then((ws) => {
          expect(ws.spec.displayName).to.equal(displayName);
          expect(ws.spec.kind).to.equal(baseline.workspaceKind);
          expect(ws.spec.podTemplate.options).to.deep.equal({
            imageConfig: baseline.imageConfig,
            podConfig: baseline.podConfig,
          });
          expect(ws.spec.podTemplate.volumes.home).to.equal(home.name);
        });
      });
  });
});
