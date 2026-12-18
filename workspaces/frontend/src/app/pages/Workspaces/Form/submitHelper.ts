import { NewPvcDraft, WorkspaceFormData, WorkspaceFormMode } from '~/app/types';
import {
  ApiWorkspaceCreateEnvelope,
  ApiWorkspaceEnvelope,
  V1PersistentVolumeAccessMode,
  WorkspacekindsWorkspaceKindListItem,
} from '~/generated/data-contracts';
import { NotebookApis } from '~/shared/api/notebookApi';
import {
  buildWorkspaceCreatePayload,
  buildWorkspaceUpdatePayload,
} from '~/shared/api/workspacePayloads';

// TODO: properly validate form data
interface ValidatedWorkspaceFormData
  extends Omit<WorkspaceFormData, 'kind' | 'imageConfig' | 'podConfig'> {
  kind: WorkspacekindsWorkspaceKindListItem;
  imageConfig: NonNullable<WorkspaceFormData['imageConfig']>;
  podConfig: NonNullable<WorkspaceFormData['podConfig']>;
}

export function isValidWorkspaceFormData(
  data: WorkspaceFormData,
): data is ValidatedWorkspaceFormData {
  return data.kind !== undefined && data.imageConfig !== undefined && data.podConfig !== undefined;
}

// Creates the PVC first, and deletes it again if the workspace cannot be created.
const createWithNewVolume = async <T>(
  api: NotebookApis,
  namespace: string,
  pvcName: string,
  newPvc: NewPvcDraft,
  createWorkspace: () => Promise<T>,
): Promise<T> => {
  await api.pvc.createPvc(namespace, {
    data: {
      name: pvcName,
      storageClassName: newPvc.storageClassName,
      requests: { storage: newPvc.storageSize },
      accessModes: [V1PersistentVolumeAccessMode.ReadWriteOnce],
    },
  });
  try {
    return await createWorkspace();
  } catch (err) {
    // A failed cleanup must not hide the reason the workspace was rejected.
    await api.pvc.deletePvc(namespace, pvcName).catch(() => undefined);
    throw err;
  }
};

export const submitFormData = (args: {
  mode: WorkspaceFormMode;
  data: WorkspaceFormData;
  api: NotebookApis;
  namespace: string;
}): Promise<ApiWorkspaceCreateEnvelope | ApiWorkspaceEnvelope> => {
  const { data, api, mode, namespace } = args;
  if (!isValidWorkspaceFormData(data)) {
    throw new Error('Invalid form data');
  }

  const podTemplate = {
    podMetadata: data.podMetadata,
    options: {
      imageConfig: data.imageConfig,
      podConfig: data.podConfig,
    },
    volumes: {
      home: data.properties.homeVolume?.pvcName,
      data: data.properties.volumes,
      secrets: data.properties.secrets,
    },
  };

  if (mode === 'create') {
    const createWorkspace = () =>
      api.workspaces.createWorkspace(namespace, {
        data: buildWorkspaceCreatePayload({
          name: data.properties.name,
          displayName: data.properties.displayName || undefined,
          kind: data.kind.name,
          paused: false,
          podTemplate,
        }),
      });
    const { homeVolume } = data.properties;
    return homeVolume?.newPvc
      ? createWithNewVolume(api, namespace, homeVolume.pvcName, homeVolume.newPvc, createWorkspace)
      : createWorkspace();
  }

  // The form displays the resource name as a fallback. Do not persist that
  // fallback as a display name unless the user changes the field.
  const displayName =
    data.properties.displayName === (data.originalDisplayName || data.properties.name)
      ? data.originalDisplayName
      : data.properties.displayName;

  return api.workspaces.updateWorkspace(namespace, data.properties.name, {
    data: buildWorkspaceUpdatePayload({
      displayName,
      paused: false,
      podTemplate,
      revision: data.revision,
    }),
  });
};
