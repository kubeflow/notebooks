import { submitFormData } from '~/app/pages/Workspaces/Form/submitHelper';
import {
  buildDefaultHomeVolume,
  getNewVolumeError,
} from '~/app/pages/Workspaces/Form/utils/defaultHomeVolume';
import { EMPTY_FORM_DATA } from '~/app/hooks/useWorkspaceFormData';
import { WorkspaceFormData } from '~/app/types';
import { NotebookApis } from '~/shared/api/notebookApi';
import { buildMockWorkspaceKind } from '~/shared/mock/mockBuilder';

describe('default home volume', () => {
  const homeVolume = buildDefaultHomeVolume('my-ws', 'standard', '/home/jovyan');
  const data: WorkspaceFormData = {
    ...EMPTY_FORM_DATA,
    kind: buildMockWorkspaceKind({}),
    imageConfig: 'image-1',
    podConfig: 'pod-1',
    properties: { ...EMPTY_FORM_DATA.properties, name: 'my-ws', homeVolume },
  };

  const createPvc = jest.fn();
  const deletePvc = jest.fn();
  const createWorkspace = jest.fn();
  const api = {
    pvc: { createPvc, deletePvc },
    workspaces: { createWorkspace },
  } as unknown as NotebookApis;
  const submit = () => submitFormData({ mode: 'create', data, api, namespace: 'team-a' });

  beforeEach(() => {
    jest.resetAllMocks();
    createPvc.mockResolvedValue({});
    deletePvc.mockResolvedValue(undefined);
    createWorkspace.mockResolvedValue({});
  });

  it('pre-fills the name, size and mount path', () => {
    expect(homeVolume).toMatchObject({
      pvcName: 'my-ws-home',
      mountPath: '/home/jovyan',
      newPvc: { storageClassName: 'standard', storageSize: '8Gi' },
    });
    expect(getNewVolumeError(homeVolume, new Set())).toBeNull();
  });

  it('rejects invalid and duplicate names and an empty size', () => {
    expect(getNewVolumeError({ ...homeVolume, pvcName: 'Bad_Name' }, new Set())).not.toBeNull();
    expect(getNewVolumeError(homeVolume, new Set(['my-ws-home']))).not.toBeNull();
    expect(
      getNewVolumeError(
        { ...homeVolume, newPvc: { ...homeVolume.newPvc!, storageSize: '' } },
        new Set(),
      ),
    ).toBe('Storage size is required');
  });

  it('creates the volume before the workspace', async () => {
    await submit();

    expect(createPvc).toHaveBeenCalledWith('team-a', {
      data: {
        name: 'my-ws-home',
        storageClassName: 'standard',
        requests: { storage: '8Gi' },
        accessModes: ['ReadWriteOnce'],
      },
    });
    expect(createPvc.mock.invocationCallOrder[0]).toBeLessThan(
      createWorkspace.mock.invocationCallOrder[0],
    );
    expect(deletePvc).not.toHaveBeenCalled();
  });

  it('deletes the new volume if the workspace cannot be created', async () => {
    createWorkspace.mockRejectedValue(new Error('rejected'));

    await expect(submit()).rejects.toThrow('rejected');
    expect(deletePvc).toHaveBeenCalledWith('team-a', 'my-ws-home');
  });

  it('does not create the workspace if the volume cannot be created', async () => {
    createPvc.mockRejectedValue(new Error('exists'));

    await expect(submit()).rejects.toThrow('exists');
    expect(createWorkspace).not.toHaveBeenCalled();
    expect(deletePvc).not.toHaveBeenCalled();
  });
});
