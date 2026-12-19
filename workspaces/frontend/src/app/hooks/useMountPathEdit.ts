import { useCallback, useState } from 'react';
import {
  getMountPathUniquenessError,
  getMountPathValidationErrorForPaths,
} from '~/app/pages/Workspaces/Form/helpers';

interface MountPathEdit {
  mountPath: string;
  mountPathError: string | null;
  isMountPathEditing: boolean;
  setMountPath: (path: string) => void;
  resetMountPath: () => void;
  handleStartMountPathEdit: () => void;
  handleConfirmMountPathEdit: () => void;
  handleCancelMountPathEdit: () => void;
}

export const useMountPathEdit = (defaultPath: string, mountedPaths: Set<string>): MountPathEdit => {
  // Cancel discards only the draft. Changing the selected resource resets both paths.
  const [confirmedPath, setConfirmedPath] = useState<string>();
  const [draft, setDraft] = useState<string>();
  const mountPath = draft ?? confirmedPath ?? defaultPath;
  const isMountPathEditing = draft !== undefined;
  const mountPathError = isMountPathEditing
    ? getMountPathValidationErrorForPaths(mountedPaths, mountPath)
    : getMountPathUniquenessError(mountedPaths, mountPath);

  const resetMountPath = useCallback(() => {
    setConfirmedPath(undefined);
    setDraft(undefined);
  }, []);

  const handleConfirmMountPathEdit = () => {
    if (isMountPathEditing && !mountPathError) {
      setConfirmedPath(draft);
      setDraft(undefined);
    }
  };

  return {
    mountPath,
    mountPathError,
    isMountPathEditing,
    setMountPath: setDraft,
    resetMountPath,
    handleStartMountPathEdit: () => setDraft(mountPath),
    handleConfirmMountPathEdit,
    handleCancelMountPathEdit: () => setDraft(undefined),
  };
};
