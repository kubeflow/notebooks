import React, { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  Drawer,
  DrawerContent,
  DrawerContentBody,
} from '@patternfly/react-core/dist/esm/components/Drawer';
import { useNotification } from 'mod-arch-core';
import { useNotebookAPI } from '~/app/hooks/useNotebookAPI';
import { WorkspaceDetails } from '~/app/pages/Workspaces/Details/WorkspaceDetails';
import { useTypedNavigate } from '~/app/routerHelper';
import DeleteModal, { DeleteOptions } from '~/shared/components/DeleteModal';
import { WorkspaceStartActionModal } from '~/app/pages/Workspaces/workspaceActions/WorkspaceStartActionModal';
import { WorkspaceStopActionModal } from '~/app/pages/Workspaces/workspaceActions/WorkspaceStopActionModal';
import { WorkspacesRedirectStep, WorkspacesWorkspaceListItem } from '~/generated/data-contracts';
import { NotebookApis } from '~/shared/api/notebookApi';
import { buildWorkspaceUpdatePayload } from '~/shared/api/workspacePayloads';
import { extractErrorMessage } from '~/shared/api/apiUtils';

const resolveRedirectTargetId = (
  redirectChain: WorkspacesRedirectStep[] | undefined,
): string | undefined => {
  if (!redirectChain || redirectChain.length === 0) {
    return undefined;
  }
  return redirectChain[redirectChain.length - 1].target.id;
};

const updateWorkspaceWithRedirects = async (args: {
  api: NotebookApis;
  namespace: string;
  workspace: WorkspacesWorkspaceListItem;
  paused: boolean;
}): Promise<void> => {
  const { api, namespace, workspace, paused } = args;
  const imageRedirectTargetId = resolveRedirectTargetId(
    workspace.podTemplate.options.imageConfig.redirectChain,
  );
  const podRedirectTargetId = resolveRedirectTargetId(
    workspace.podTemplate.options.podConfig.redirectChain,
  );
  const workspaceEnvelope = await api.workspaces.getWorkspace(namespace, workspace.name);
  const currentState = workspaceEnvelope.data;
  await api.workspaces.updateWorkspace(namespace, workspace.name, {
    data: buildWorkspaceUpdatePayload({
      displayName: currentState.displayName,
      paused,
      podTemplate: {
        podMetadata: currentState.podTemplate.podMetadata,
        volumes: currentState.podTemplate.volumes,
        options: {
          imageConfig: imageRedirectTargetId ?? currentState.podTemplate.options.imageConfig,
          podConfig: podRedirectTargetId ?? currentState.podTemplate.options.podConfig,
        },
      },
      revision: currentState.revision,
    }),
  });
};

export enum ActionType {
  ViewDetails = 'ViewDetails',
  Edit = 'Edit',
  Delete = 'Delete',
  Start = 'Start',
  Stop = 'Stop',
}

export interface WorkspaceAction {
  action: ActionType;
  workspace: WorkspacesWorkspaceListItem;
  onActionDone?: () => void;
}

type RequestAction = (args: Pick<WorkspaceAction, 'workspace' | 'onActionDone'>) => void;

export type WorkspaceActionsContextType = {
  requestViewDetailsAction: RequestAction;
  requestEditAction: RequestAction;
  requestDeleteAction: RequestAction;
  requestStartAction: RequestAction;
  requestStopAction: RequestAction;
  isDrawerExpanded: boolean;
};

export const WorkspaceActionsContext = React.createContext<WorkspaceActionsContextType | undefined>(
  undefined,
);

export const useWorkspaceActionsContext = (): WorkspaceActionsContextType => {
  const context = useContext(WorkspaceActionsContext);
  if (!context) {
    throw new Error(
      'useWorkspaceActionsContext must be used within a WorkspaceActionsContextProvider',
    );
  }
  return context;
};

interface WorkspaceActionsContextProviderProps {
  children: React.ReactNode;
}

export const WorkspaceActionsContextProvider: React.FC<WorkspaceActionsContextProviderProps> = ({
  children,
}) => {
  const navigate = useTypedNavigate();
  const notification = useNotification();
  const { api } = useNotebookAPI();
  const [activeWsAction, setActiveWsAction] = useState<WorkspaceAction | null>(null);
  const [homeVolumeName, setHomeVolumeName] = useState<string | undefined>();

  const drawerContent = (
    <>
      {activeWsAction && (
        <WorkspaceDetails
          workspace={activeWsAction.workspace}
          onCloseClick={() => setActiveWsAction(null)}
          onDeleteClick={() => requestDeleteAction({ workspace: activeWsAction.workspace })}
          onEditClick={() => {
            requestEditAction({ workspace: activeWsAction.workspace });
            executeEditAction();
          }}
        />
      )}
    </>
  );

  const onCloseActionAlertDialog = useCallback(() => {
    setActiveWsAction(null);
  }, []);

  const createActionRequester =
    (actionType: ActionType) =>
    (args: { workspace: WorkspacesWorkspaceListItem; onActionDone?: () => void }) =>
      setActiveWsAction({ action: actionType, ...args });

  const requestViewDetailsAction = createActionRequester(ActionType.ViewDetails);
  const requestEditAction = createActionRequester(ActionType.Edit);
  const requestDeleteAction = createActionRequester(ActionType.Delete);
  const requestStartAction = createActionRequester(ActionType.Start);
  const requestStopAction = createActionRequester(ActionType.Stop);

  const executeEditAction = useCallback(() => {
    if (!activeWsAction || activeWsAction.action !== ActionType.Edit) {
      return;
    }
    navigate('workspaceEdit', {
      state: {
        namespace: activeWsAction.workspace.namespace,
        workspaceName: activeWsAction.workspace.name,
        workspaceKindName: activeWsAction.workspace.workspaceKind.name,
      },
    });
  }, [navigate, activeWsAction]);

  const executeDeleteAction = useCallback(
    async (options?: DeleteOptions) => {
      if (!activeWsAction || activeWsAction.action !== ActionType.Delete) {
        return;
      }

      const workspaceName = activeWsAction.workspace.name;
      const workspaceNamespace = activeWsAction.workspace.namespace;
      let volumeToDelete = options?.deleteHomeVolume ? homeVolumeName : undefined;
      if (options?.deleteHomeVolume && !volumeToDelete) {
        const envelope = await api.workspaces.getWorkspace(workspaceNamespace, workspaceName);
        volumeToDelete = envelope.data.podTemplate.volumes.home;
      }
      await api.workspaces.deleteWorkspace(workspaceNamespace, workspaceName);
      if (volumeToDelete) {
        try {
          await api.pvc.deletePvc(workspaceNamespace, volumeToDelete);
          notification.info(
            `Workspace '${workspaceName}' and home volume '${volumeToDelete}' deleted successfully`,
          );
        } catch (err) {
          const error = extractErrorMessage(err);
          const message = typeof error === 'string' ? error : error.error.message;
          notification.warning(
            `Workspace '${workspaceName}' deleted, but home volume '${volumeToDelete}' could not be deleted. ${message}`,
          );
        }
      } else {
        notification.info(`Workspace '${workspaceName}' deleted successfully`);
      }
      activeWsAction.onActionDone?.();
    },
    [api, activeWsAction, homeVolumeName, notification],
  );

  useEffect(() => {
    if (!activeWsAction || activeWsAction.action !== ActionType.Delete) {
      setHomeVolumeName(undefined);
      return;
    }

    const workspaceName = activeWsAction.workspace.name;
    const workspaceNamespace = activeWsAction.workspace.namespace;
    let cancelled = false;
    Promise.resolve(api.workspaces.getWorkspace(workspaceNamespace, workspaceName))
      .then((envelope) => {
        if (!cancelled) {
          setHomeVolumeName(envelope.data.podTemplate.volumes.home);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setHomeVolumeName(undefined);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeWsAction, api]);

  useEffect(() => {
    if (!activeWsAction) {
      return;
    }

    const { action } = activeWsAction;
    switch (action) {
      case ActionType.Edit:
        executeEditAction();
        break;
      case ActionType.Delete:
      case ActionType.ViewDetails:
      case ActionType.Start:
      case ActionType.Stop:
        break;
      default: {
        const value: never = action;
        console.error('Unreachable code', value);
      }
    }
  }, [activeWsAction, executeEditAction]);

  const isDrawerExpanded = activeWsAction?.action === ActionType.ViewDetails;

  const contextValue = useMemo(
    () => ({
      requestViewDetailsAction,
      requestEditAction,
      requestDeleteAction,
      requestStartAction,
      requestStopAction,
      isDrawerExpanded,
    }),
    [
      requestViewDetailsAction,
      requestEditAction,
      requestDeleteAction,
      requestStartAction,
      requestStopAction,
      isDrawerExpanded,
    ],
  );

  return (
    <WorkspaceActionsContext.Provider value={contextValue}>
      <Drawer
        isInline
        isExpanded={isDrawerExpanded}
        onExpand={() => {
          /* drawer expanded */
        }}
      >
        <DrawerContent panelContent={drawerContent} data-testid="workspace-actions-drawer-content">
          <DrawerContentBody>
            {children}
            {activeWsAction && (
              <>
                {activeWsAction.action === ActionType.Start && (
                  <WorkspaceStartActionModal
                    isOpen
                    onClose={onCloseActionAlertDialog}
                    workspace={activeWsAction.workspace}
                    onStart={async () =>
                      api.workspaces.updateWorkspacePauseState(
                        activeWsAction.workspace.namespace,
                        activeWsAction.workspace.name,
                        {
                          data: { paused: false },
                        },
                      )
                    }
                    onActionDone={activeWsAction.onActionDone}
                    onUpdateAndStart={async () => {
                      await updateWorkspaceWithRedirects({
                        api,
                        namespace: activeWsAction.workspace.namespace,
                        workspace: activeWsAction.workspace,
                        paused: false,
                      });
                    }}
                  />
                )}
                {activeWsAction.action === ActionType.Stop && (
                  <WorkspaceStopActionModal
                    isOpen
                    onClose={onCloseActionAlertDialog}
                    workspace={activeWsAction.workspace}
                    onStop={async () =>
                      api.workspaces.updateWorkspacePauseState(
                        activeWsAction.workspace.namespace,
                        activeWsAction.workspace.name,
                        {
                          data: { paused: true },
                        },
                      )
                    }
                    onActionDone={activeWsAction.onActionDone}
                    onUpdateAndStop={async () => {
                      await updateWorkspaceWithRedirects({
                        api,
                        namespace: activeWsAction.workspace.namespace,
                        workspace: activeWsAction.workspace,
                        paused: true,
                      });
                    }}
                  />
                )}
                {activeWsAction.action === ActionType.Delete && (
                  <DeleteModal
                    isOpen
                    resourceName={activeWsAction.workspace.name}
                    namespace={activeWsAction.workspace.namespace}
                    title="Delete workspace?"
                    homeVolumeName={homeVolumeName}
                    onClose={() => setActiveWsAction(null)}
                    onDelete={async (_resourceName, options) => executeDeleteAction(options)}
                  />
                )}
              </>
            )}
          </DrawerContentBody>
        </DrawerContent>
      </Drawer>
    </WorkspaceActionsContext.Provider>
  );
};
