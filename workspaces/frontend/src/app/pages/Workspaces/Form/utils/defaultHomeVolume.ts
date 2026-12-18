import { PVC_NAME_REGEX } from '~/app/hooks/useVolumesFormState';
import { WorkspacesPodVolumeMountValue } from '~/app/types';

export const DEFAULT_HOME_VOLUME_SIZE = '8Gi';

export const getDefaultHomeVolumeName = (workspaceName: string): string =>
  workspaceName ? `${workspaceName}-home` : '';

export const buildDefaultHomeVolume = (
  workspaceName: string,
  storageClassName: string,
  mountPath: string,
): WorkspacesPodVolumeMountValue => ({
  pvcName: getDefaultHomeVolumeName(workspaceName),
  mountPath,
  readOnly: false,
  isAttached: false,
  newPvc: { storageClassName, storageSize: DEFAULT_HOME_VOLUME_SIZE, isNameCustom: false },
});

/** Returns why a draft volume cannot be created, or null if it can. */
export const getNewVolumeError = (
  volume: WorkspacesPodVolumeMountValue,
  usedPvcNames: Set<string>,
): string | null => {
  if (!volume.newPvc) {
    return null;
  }
  if (!volume.pvcName) {
    return 'Volume name is required';
  }
  if (volume.pvcName.length > 253 || !PVC_NAME_REGEX.test(volume.pvcName)) {
    return 'Volume name must use lowercase letters, numbers, hyphens or dots, and start and end with a letter or number';
  }
  if (usedPvcNames.has(volume.pvcName)) {
    return 'A volume with this name is already mounted in the workspace';
  }
  if (!(parseFloat(volume.newPvc.storageSize) > 0)) {
    return 'Storage size is required';
  }
  return null;
};
