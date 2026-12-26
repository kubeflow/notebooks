import { pvc } from '../../../models/pvc';
import { secret } from '../../../models/secret';
import { workspace, WorkspaceState } from '../../../models/workspace';
import { workspaceFormPage } from '../../../pages/workspaceForm';
import { workspacesPage } from '../../../pages/workspaces';

describe('Workspace: user edits a Workspace', () => {
  it('renames a paused Workspace, resumes it and keeps its volumes', () => {
    const home = pvc.create();
    const data = pvc.create();
    const creds = secret.create();
    const volumes = {
      home: home.name,
      data: [{ pvcName: data.name, mountPath: '/data/e2e', readOnly: true }],
      secrets: [{ secretName: creds.name, mountPath: '/secrets/e2e', defaultMode: 0o400 }],
    };
    const newDisplayName = 'Renamed Workspace (E2E)';
    const ws = workspace.create({
      spec: { paused: true, displayName: 'Original Workspace (E2E)', podTemplate: { volumes } },
    });
    // Let the controller finish writing status first, or the save can hit a stale-cache conflict (#1411).
    workspace.waitForState(ws.name, WorkspaceState.Paused);

    workspacesPage.visit();
    workspacesPage.clickEdit(ws.name);

    // Kind, image and pod config keep their current values.
    workspaceFormPage.clickNext();
    workspaceFormPage.clickNext();
    workspaceFormPage.clickNext();
    workspaceFormPage.typeDisplayName(newDisplayName);
    workspaceFormPage.clickNext();
    workspaceFormPage.clickSave();

    workspacesPage.findRow(ws.name).should('contain.text', newDisplayName);
    // Saving from the edit form resumes a paused Workspace.
    workspace.waitForState(ws.name, WorkspaceState.Running).then(({ spec }) => {
      expect(spec.displayName).to.equal(newDisplayName);
      expect(spec.paused).to.equal(false);
      expect(spec.podTemplate.volumes).to.deep.equal(volumes);
    });
  });
});
