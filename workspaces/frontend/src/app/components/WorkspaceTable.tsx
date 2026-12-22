import React, {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Timestamp } from '@patternfly/react-core/dist/esm/components/Timestamp';
import { Label } from '@patternfly/react-core/dist/esm/components/Label';
import { ExclamationTriangleIcon } from '@patternfly/react-icons/dist/esm/icons/exclamation-triangle-icon';
import { ExclamationCircleIcon } from '@patternfly/react-icons/dist/esm/icons/exclamation-circle-icon';
import { PlayIcon } from '@patternfly/react-icons/dist/esm/icons/play-icon';
import { StopIcon } from '@patternfly/react-icons/dist/esm/icons/stop-icon';
import {
  PaginationVariant,
  Pagination,
} from '@patternfly/react-core/dist/esm/components/Pagination';
import { Content } from '@patternfly/react-core/dist/esm/components/Content';
import { Tooltip } from '@patternfly/react-core/dist/esm/components/Tooltip';
import { Bullseye } from '@patternfly/react-core/dist/esm/layouts/Bullseye';
import { Flex, FlexItem } from '@patternfly/react-core/dist/esm/layouts/Flex';
import { Button } from '@patternfly/react-core/dist/esm/components/Button';
import { ToolbarItem } from '@patternfly/react-core/dist/esm/components/Toolbar';
import {
  Table,
  TableText,
  Thead,
  Tr,
  Th,
  Tbody,
  Td,
  ThProps,
  ActionsColumn,
  IAction,
  IActions,
} from '@patternfly/react-table/dist/esm/components/Table';
import { formatDistanceToNow } from 'date-fns/formatDistanceToNow';
import { DataFieldKey, defineDataFields, SortableDataFieldKey } from '~/app/filterableDataHelper';
import { useTypedNavigate } from '~/app/routerHelper';
import { buildKindLogoDictionary } from '~/app/actions/WorkspaceKindsActions';
import useWorkspaceKinds from '~/app/hooks/useWorkspaceKinds';
import { useStableSortedRows } from '~/app/hooks/useStableSortedRows';
import { WorkspaceConnectAction } from '~/app/pages/Workspaces/WorkspaceConnectAction';
import WorkspaceKindImage from '~/app/components/WorkspaceKindImage';
import ImageFallback from '~/shared/components/ImageFallback';
import {
  extractResourceValue,
  formatResourceFromWorkspace,
  formatWorkspaceIdleState,
  parseResourceValue,
  extractWorkspaceStateColor,
  normalizeWorkspaceState,
  WORKSPACE_STATE_COLORS,
  ActivityWarningLevel,
  getActivityStatus,
  formatTimeRemaining,
  getWorkspaceDisplayName,
} from '~/shared/utilities/WorkspaceUtils';
import CustomEmptyState from '~/shared/components/CustomEmptyState';
import { WorkspacesWorkspaceListItem, V1Beta1WorkspaceState } from '~/generated/data-contracts';
import { RedirectIconWithPopover } from '~/app/components/RedirectIconWithPopover';
import { POLL_INTERVAL } from '~/shared/utilities/const';
import { RefreshCounter } from '~/app/components/RefreshCounter';
import ToolbarFilter, {
  FilterConfigMap,
  FilterValue,
  ToolbarFilterRef,
} from '~/shared/components/ToolbarFilter';
import { useToolbarFilters, applyFilters } from '~/shared/hooks/useToolbarFilters';
import { useWorkspaceActionsContext } from '~/app/context/WorkspaceActionsContext';

const {
  fields: wsTableColumns,
  keyArray: wsTableColumnKeyArray,
  sortableKeyArray: sortableWsTableColumnKeyArray,
} = defineDataFields({
  name: { label: 'Name', isFilterable: true, isSortable: true, width: 20 },
  image: { label: 'Image', isFilterable: true, isSortable: true, width: 15 },
  podConfig: { label: 'Pod config', isFilterable: true, isSortable: true, width: 15 },
  kind: { label: 'Kind', isFilterable: true, isSortable: true, width: 10 },
  namespace: { label: 'Namespace', isFilterable: true, isSortable: true, width: 15 },
  state: { label: 'State', isFilterable: true, isSortable: true, width: 10 },
  gpu: { label: 'GPU', isFilterable: true, isSortable: true, width: 15 },
  idleGpu: { label: 'Idle GPU', isFilterable: true, isSortable: true, width: 15 },
  lastActivity: { label: 'Last activity', isFilterable: false, isSortable: true, width: 15 },
  connect: { label: '', isFilterable: false, isSortable: false, width: undefined },
  actions: { label: '', isFilterable: false, isSortable: false, width: undefined },
});

export type WorkspaceTableColumnKeys = DataFieldKey<typeof wsTableColumns>;
type WorkspaceTableSortableColumnKeys = SortableDataFieldKey<typeof wsTableColumns>;

interface WorkspaceTableProps {
  workspaces: WorkspacesWorkspaceListItem[];
  refreshWorkspaces: () => void | Promise<unknown>;
  namespace?: string;
  canCreateWorkspaces?: boolean;
  hiddenColumns?: WorkspaceTableColumnKeys[];
  rowActions?: (workspace: WorkspacesWorkspaceListItem) => IActions;
}

const filterConfig = {
  name: { type: 'text', label: 'Name', placeholder: 'Filter by name' },
  kind: { type: 'text', label: 'Kind', placeholder: 'Filter by kind' },
  image: { type: 'text', label: 'Image', placeholder: 'Filter by image' },
  podConfig: { type: 'text', label: 'Pod config', placeholder: 'Filter by pod config' },
  state: {
    type: 'select',
    label: 'State',
    placeholder: 'Filter by state',
    options: (Object.keys(WORKSPACE_STATE_COLORS) as V1Beta1WorkspaceState[])
      .sort((a, b) => a.localeCompare(b))
      .map((state) => ({
        value: state,
        label: state,
      })),
  },
  namespace: { type: 'text', label: 'Namespace', placeholder: 'Filter by namespace' },
  idleGpu: { type: 'text', label: 'Idle GPU', placeholder: 'Filter by idle GPU' },
} as const satisfies FilterConfigMap<string>;

type WorkspaceFilterKey = keyof typeof filterConfig;

// Defines which filters should appear in the dropdown
const visibleFilterKeys: readonly WorkspaceFilterKey[] = ['name', 'kind', 'image', 'state'];

const ACTIVITY_WARNING_ICONS: Record<ActivityWarningLevel, React.ReactNode> = {
  [ActivityWarningLevel.Warning]: (
    <ExclamationTriangleIcon
      color="var(--pf-t--global--icon--color--status--warning--default)"
      data-testid="activity-warning-indicator"
      aria-label="Activity warning"
    />
  ),
  [ActivityWarningLevel.Critical]: (
    <ExclamationCircleIcon
      color="var(--pf-t--global--icon--color--status--danger--default)"
      data-testid="activity-critical-indicator"
      aria-label="Activity critical"
    />
  ),
  [ActivityWarningLevel.None]: null,
};

const getGpuSortValue = (workspace: WorkspacesWorkspaceListItem): number => {
  const rawGpu = extractResourceValue(workspace, 'gpu');
  if (rawGpu === undefined) {
    return -1;
  }
  const [gpuCount] = parseResourceValue(rawGpu, 'gpu');
  return gpuCount ?? -1;
};

const LastActivityCell: React.FC<{ workspace: WorkspacesWorkspaceListItem }> = ({ workspace }) => {
  const { activity } = workspace;

  if (activity.lastActivity === 0) {
    return <span className="pf-v6-c-timestamp pf-m-help-text">unknown</span>;
  }

  const timestamp = (
    <Timestamp date={new Date(activity.lastActivity)}>
      {formatDistanceToNow(new Date(activity.lastActivity), { addSuffix: true })}
    </Timestamp>
  );

  const { warningLevel, timeRemainingMs, actionMessage } = getActivityStatus(workspace);
  const eligibleAfter = activity.rules?.pauseWorkspace?.eligibleAfter;

  if (eligibleAfter == null) {
    return timestamp;
  }

  const action = actionMessage ?? 'paused';
  const tooltipTime =
    timeRemainingMs != null
      ? formatTimeRemaining(timeRemainingMs)
      : formatDistanceToNow(new Date(eligibleAfter));

  return (
    <Tooltip
      data-testid="workspace-lastActivity-tooltip"
      content={`Workspace will be ${action} in ${tooltipTime}`}
    >
      <span>
        {timestamp} {ACTIVITY_WARNING_ICONS[warningLevel]}
      </span>
    </Tooltip>
  );
};

export interface WorkspaceTableRef {
  clearAllFilters: () => void;
  setFilter: (key: WorkspaceFilterKey, value: FilterValue) => void;
}

const WorkspaceTable = React.forwardRef<WorkspaceTableRef, WorkspaceTableProps>(
  (
    {
      workspaces,
      refreshWorkspaces,
      namespace,
      canCreateWorkspaces = true,
      hiddenColumns = [],
      rowActions = () => [],
    },
    ref,
  ) => {
    const normalizedWorkspaces = useMemo(
      () =>
        workspaces.map((ws) => ({
          ...ws,
          state: normalizeWorkspaceState(ws.state),
        })),
      [workspaces],
    );

    const [workspaceKinds] = useWorkspaceKinds(namespace);
    const [activeRedirectPopover, setActiveRedirectPopover] = useState<string | null>(null);
    const [pinnedRedirectPopover, setPinnedRedirectPopover] = useState<string | null>(null);
    const [manualRefreshCount, setManualRefreshCount] = useState(0);

    const { filterValues, setFilter, clearAllFilters } =
      useToolbarFilters<WorkspaceFilterKey>(filterConfig);

    const [activeSortColumnKey, setActiveSortColumnKey] =
      useState<WorkspaceTableSortableColumnKeys | null>('lastActivity');
    const [activeSortDirection, setActiveSortDirection] = useState<'asc' | 'desc' | null>('desc');
    const [page, setPage] = useState(1);
    const [perPage, setPerPage] = useState(10);

    const navigate = useTypedNavigate();
    const { requestStartAction, requestStopAction } = useWorkspaceActionsContext();
    const kindLogoDict = buildKindLogoDictionary(workspaceKinds);

    const toolbarFilterRef = useRef<ToolbarFilterRef<WorkspaceFilterKey> | null>(null);

    useImperativeHandle(ref, () => ({
      clearAllFilters,
      setFilter,
    }));

    const createWorkspace = useCallback(() => {
      navigate('workspaceCreate');
    }, [navigate]);

    const emptyState = useMemo(
      () => <CustomEmptyState onClearFilters={clearAllFilters} />,
      [clearAllFilters],
    );

    const filterableProperties: Record<
      WorkspaceFilterKey,
      (ws: WorkspacesWorkspaceListItem) => string | string[]
    > = useMemo(
      () => ({
        name: (ws) => [getWorkspaceDisplayName(ws), ws.name],
        kind: (ws) => ws.workspaceKind.name,
        image: (ws) => ws.podTemplate.options.imageConfig.current.displayName,
        podConfig: (ws) => ws.podTemplate.options.podConfig.current.displayName,
        state: (ws) => ws.state,
        namespace: (ws) => ws.namespace,
        idleGpu: (ws) => formatWorkspaceIdleState(ws),
      }),
      [],
    );
    const filteredWorkspaces = useMemo(
      () => applyFilters(normalizedWorkspaces, filterValues, filterableProperties),
      [normalizedWorkspaces, filterValues, filterableProperties],
    );

    const visibleColumnKeys: WorkspaceTableColumnKeys[] = useMemo(
      () =>
        hiddenColumns.length
          ? wsTableColumnKeyArray.filter((col) => !hiddenColumns.includes(col))
          : wsTableColumnKeyArray,
      [hiddenColumns],
    );

    const visibleSortableColumnKeys: WorkspaceTableSortableColumnKeys[] = useMemo(
      () => sortableWsTableColumnKeyArray.filter((col) => visibleColumnKeys.includes(col)),
      [visibleColumnKeys],
    );

    // Column sorting
    const getSortableRowValues = (
      workspace: WorkspacesWorkspaceListItem,
    ): Record<WorkspaceTableSortableColumnKeys, string | number> => ({
      name: getWorkspaceDisplayName(workspace),
      kind: workspace.workspaceKind.name,
      namespace: workspace.namespace,
      image: workspace.podTemplate.options.imageConfig.current.displayName,
      podConfig: workspace.podTemplate.options.podConfig.current.displayName,
      state: workspace.state,
      gpu: getGpuSortValue(workspace),
      idleGpu: formatWorkspaceIdleState(workspace),
      lastActivity: workspace.activity.lastActivity,
    });

    const getRowId = useCallback(
      (workspace: WorkspacesWorkspaceListItem) => `${workspace.namespace}/${workspace.name}`,
      [],
    );

    const compareWorkspaces = useCallback(
      (a: WorkspacesWorkspaceListItem, b: WorkspacesWorkspaceListItem) => {
        if (activeSortColumnKey === null) {
          return 0;
        }

        const aValue = getSortableRowValues(a)[activeSortColumnKey];
        const bValue = getSortableRowValues(b)[activeSortColumnKey];

        if (typeof aValue === 'number' && typeof bValue === 'number') {
          // Numeric sort
          return activeSortDirection === 'asc' ? aValue - bValue : bValue - aValue;
        }
        // String sort
        return activeSortDirection === 'asc'
          ? String(aValue).localeCompare(String(bValue))
          : String(bValue).localeCompare(String(aValue));
      },
      [activeSortColumnKey, activeSortDirection],
    );

    // Row order only changes in response to an explicit user action, never from a background
    // poll tick on its own. Sorting/filtering/paging re-sort immediately (they don't need new
    // data); clicking "Refresh" can't resort immediately since the resulting data hasn't arrived
    // yet, so it's a separate "pending" trigger consumed by the next data update instead.
    const instantResortKey = useMemo(
      () =>
        JSON.stringify({
          sort: `${activeSortColumnKey ?? ''}-${activeSortDirection ?? ''}`,
          filters: filterValues,
          page,
          perPage,
        }),
      [activeSortColumnKey, activeSortDirection, filterValues, page, perPage],
    );

    const sortedWorkspaces = useStableSortedRows(
      filteredWorkspaces,
      getRowId,
      compareWorkspaces,
      instantResortKey,
      manualRefreshCount,
    );

    useEffect(() => {
      const totalPages = Math.max(1, Math.ceil(sortedWorkspaces.length / perPage) || 1);
      if (page > totalPages) {
        setPage(totalPages);
      }
    }, [sortedWorkspaces.length, perPage, page]);

    const getSortParams = (columnKey: WorkspaceTableColumnKeys): ThProps['sort'] => {
      const sortableColumnKey = columnKey as WorkspaceTableSortableColumnKeys;
      if (!visibleSortableColumnKeys.includes(sortableColumnKey)) {
        return undefined;
      }
      const activeSortColumnIndex = activeSortColumnKey
        ? visibleSortableColumnKeys.indexOf(activeSortColumnKey)
        : undefined;
      return {
        sortBy: {
          index: activeSortColumnIndex,
          direction: activeSortDirection || 'asc',
          defaultDirection: 'asc', // starting sort direction when first sorting a column. Defaults to 'asc'
        },
        onSort: (_event, _index, direction) => {
          setActiveSortColumnKey(sortableColumnKey);
          setActiveSortDirection(direction);
        },
        columnIndex: visibleSortableColumnKeys.indexOf(sortableColumnKey),
      };
    };

    // Column-specific modifiers and special properties
    const getColumnModifier = (
      columnKey: WorkspaceTableColumnKeys,
    ): 'wrap' | 'nowrap' | undefined => {
      switch (columnKey) {
        case 'name':
        case 'kind':
          return 'nowrap';
        case 'image':
        case 'podConfig':
        case 'namespace':
        case 'state':
        case 'gpu':
          return 'wrap';
        case 'lastActivity':
          return 'nowrap';
        default:
          return undefined;
      }
    };

    const getSpecialColumnProps = (columnKey: WorkspaceTableColumnKeys) => {
      switch (columnKey) {
        case 'connect':
          return { screenReaderText: 'Connect action', hasContent: false };
        case 'actions':
          return { screenReaderText: 'Primary action', hasContent: false };
        default:
          return { hasContent: true };
      }
    };

    // Pagination
    const onSetPage = (
      _event: React.MouseEvent | React.KeyboardEvent | MouseEvent,
      newPage: number,
    ) => {
      setPage(newPage);
    };

    const onPerPageSelect = (
      _event: React.MouseEvent | React.KeyboardEvent | MouseEvent,
      newPerPage: number,
      newPage: number,
    ) => {
      setPerPage(newPerPage);
      setPage(newPage);
    };

    // Toolbar actions
    const toolbarActions = canCreateWorkspaces ? (
      <ToolbarItem>
        <Button
          variant="primary"
          ouiaId="Primary"
          onClick={createWorkspace}
          data-testid="create-workspace-button"
        >
          Create workspace
        </Button>
      </ToolbarItem>
    ) : undefined;

    return (
      <>
        <Content style={{ display: 'flex', alignItems: 'flex-start', columnGap: '20px' }}>
          <ToolbarFilter
            ref={toolbarFilterRef}
            filterConfig={filterConfig}
            visibleFilterKeys={visibleFilterKeys}
            filterValues={filterValues}
            onFilterChange={setFilter}
            onClearAllFilters={clearAllFilters}
            toolbarActions={toolbarActions}
            testIdPrefix="filter-workspaces"
          />
        </Content>
        <div style={{ display: 'grid' }}>
          <div style={{ overflowX: 'auto' }}>
            <Table
              data-testid="workspaces-table"
              aria-label="Sortable table"
              ouiaId="SortableTable"
              variant="compact"
              style={{ minWidth: '1200px' }}
            >
              <Thead>
                <Tr>
                  {visibleColumnKeys.map((columnKey) => {
                    const specialProps = getSpecialColumnProps(columnKey);
                    const modifier = getColumnModifier(columnKey);

                    return (
                      <Th
                        key={`workspace-table-column-${columnKey}`}
                        width={wsTableColumns[columnKey].width}
                        sort={specialProps.hasContent ? getSortParams(columnKey) : undefined}
                        aria-label={specialProps.hasContent ? columnKey : undefined}
                        modifier={modifier}
                        screenReaderText={specialProps.screenReaderText}
                      >
                        {specialProps.hasContent ? wsTableColumns[columnKey].label : undefined}
                      </Th>
                    );
                  })}
                </Tr>
              </Thead>
              {sortedWorkspaces.length > 0 &&
                sortedWorkspaces
                  .slice(perPage * (page - 1), perPage * page)
                  .map((workspace, rowIndex) => {
                    const rowId = getRowId(workspace);
                    return (
                      <Tbody id="workspaces-table-content" key={rowId} data-testid="table-body">
                        <Tr
                          id={`workspaces-table-row-${rowIndex + 1}`}
                          data-testid={`workspace-row-${rowIndex}`}
                          data-resource-name={workspace.name}
                          isStriped={rowIndex % 2 === 0}
                        >
                          {visibleColumnKeys.map((columnKey) => {
                            if (columnKey === 'connect') {
                              return (
                                <Td
                                  dataLabel={wsTableColumns[columnKey].label}
                                  modifier="fitContent"
                                  hasAction
                                  key="connect"
                                >
                                  <TableText>
                                    <WorkspaceConnectAction workspace={workspace} />
                                  </TableText>
                                </Td>
                              );
                            }

                            if (columnKey === 'actions') {
                              return (
                                <Td
                                  isActionCell
                                  key="actions"
                                  data-testid="action-column"
                                  className="kubeflow-workspace-actions-cell"
                                >
                                  <Flex
                                    justifyContent={{ default: 'justifyContentFlexEnd' }}
                                    alignItems={{ default: 'alignItemsCenter' }}
                                    gap={{ default: 'gapXs' }}
                                  >
                                    {!workspace.paused ? (
                                      <Tooltip content="Stop workspace" trigger="mouseenter">
                                        <Button
                                          variant="plain"
                                          hasNoPadding
                                          aria-label="stop workspace"
                                          icon={<StopIcon aria-label="stop workspace" />}
                                          data-testid={`stop${workspace.name}`}
                                          onClick={() =>
                                            requestStopAction({
                                              workspace,
                                              onActionDone: refreshWorkspaces,
                                            })
                                          }
                                        />
                                      </Tooltip>
                                    ) : (
                                      <Tooltip content="Start workspace" trigger="mouseenter">
                                        <Button
                                          variant="plain"
                                          hasNoPadding
                                          aria-label="start workspace"
                                          icon={<PlayIcon />}
                                          data-testid={`start${workspace.name}`}
                                          onClick={() =>
                                            requestStartAction({
                                              workspace,
                                              onActionDone: refreshWorkspaces,
                                            })
                                          }
                                        />
                                      </Tooltip>
                                    )}
                                    <ActionsColumn
                                      items={rowActions(workspace).map((action) => ({
                                        ...action,
                                        'data-testid': `action-${action.id || ''}`,
                                      }))}
                                    />
                                  </Flex>
                                </Td>
                              );
                            }

                            return (
                              <Td
                                key={columnKey}
                                data-testid={
                                  columnKey === 'name'
                                    ? 'workspace-name'
                                    : columnKey === 'state'
                                      ? 'state-label'
                                      : `workspace-${columnKey}`
                                }
                                dataLabel={wsTableColumns[columnKey].label}
                              >
                                {columnKey === 'name' &&
                                  (() => {
                                    const viewDetailsAction = rowActions(workspace).find(
                                      (action): action is IAction =>
                                        !('isSeparator' in action && action.isSeparator) &&
                                        action.id === 'viewDetails',
                                    );

                                    return viewDetailsAction ? (
                                      <Button
                                        variant="link"
                                        isInline
                                        // Looks like plain text until hovered/focused, then reveals link styling.
                                        // See the `workspace-name-btn` rule in app.css.
                                        className="pf-v6-u-text-color-regular workspace-name-btn"
                                        data-testid="workspace-name-link"
                                        onClick={(event) =>
                                          viewDetailsAction.onClick?.(event, rowIndex, {}, {})
                                        }
                                      >
                                        {getWorkspaceDisplayName(workspace)}
                                      </Button>
                                    ) : (
                                      getWorkspaceDisplayName(workspace)
                                    );
                                  })()}
                                {columnKey === 'image' && (
                                  <Content>
                                    <Tooltip
                                      data-testid="workspace-image-description-tooltip"
                                      content={
                                        workspace.podTemplate.options.imageConfig.current
                                          .description
                                      }
                                    >
                                      <span data-testid="workspace-image-name">
                                        {
                                          workspace.podTemplate.options.imageConfig.current
                                            .displayName
                                        }
                                      </span>
                                    </Tooltip>{' '}
                                    <RedirectIconWithPopover
                                      redirectChain={
                                        workspace.podTemplate.options.imageConfig.redirectChain
                                      }
                                      popoverId={`${workspace.name}-image`}
                                      activePopoverId={activeRedirectPopover}
                                      pinnedPopoverId={pinnedRedirectPopover}
                                      onActiveChange={setActiveRedirectPopover}
                                      onPinnedChange={setPinnedRedirectPopover}
                                    />
                                  </Content>
                                )}
                                {columnKey === 'podConfig' && (
                                  <Content>
                                    <Tooltip
                                      data-testid="workspace-pod-config-description-tooltip"
                                      content={
                                        workspace.podTemplate.options.podConfig.current.description
                                      }
                                    >
                                      <span data-testid="workspace-pod-config-name">
                                        {
                                          workspace.podTemplate.options.podConfig.current
                                            .displayName
                                        }
                                      </span>
                                    </Tooltip>{' '}
                                    <RedirectIconWithPopover
                                      redirectChain={
                                        workspace.podTemplate.options.podConfig.redirectChain
                                      }
                                      popoverId={`${workspace.name}-podConfig`}
                                      activePopoverId={activeRedirectPopover}
                                      pinnedPopoverId={pinnedRedirectPopover}
                                      onActiveChange={setActiveRedirectPopover}
                                      onPinnedChange={setPinnedRedirectPopover}
                                    />
                                  </Content>
                                )}
                                {columnKey === 'kind' && (
                                  <WorkspaceKindImage
                                    imageSrc={kindLogoDict[workspace.workspaceKind.name]}
                                    skeletonWidth="20px"
                                    fallback={
                                      <ImageFallback
                                        imageSrc={kindLogoDict[workspace.workspaceKind.name]}
                                      />
                                    }
                                    assetType="logo"
                                    kindName={workspace.workspaceKind.name}
                                  >
                                    {(validSrc) => (
                                      <Tooltip content={workspace.workspaceKind.name}>
                                        <img
                                          src={validSrc}
                                          alt={workspace.workspaceKind.name}
                                          style={{
                                            width: '20px',
                                            height: '20px',
                                            cursor: 'pointer',
                                          }}
                                        />
                                      </Tooltip>
                                    )}
                                  </WorkspaceKindImage>
                                )}
                                {columnKey === 'namespace' && workspace.namespace}
                                {columnKey === 'state' && (
                                  <div className="pf-v6-u-display-inline-block">
                                    <Tooltip content={workspace.stateMessage || workspace.state}>
                                      <Label color={extractWorkspaceStateColor(workspace.state)}>
                                        {workspace.state}
                                      </Label>
                                    </Tooltip>
                                  </div>
                                )}
                                {columnKey === 'gpu' &&
                                  formatResourceFromWorkspace(workspace, 'gpu')}
                                {columnKey === 'idleGpu' && formatWorkspaceIdleState(workspace)}
                                {columnKey === 'lastActivity' && (
                                  <LastActivityCell workspace={workspace} />
                                )}
                              </Td>
                            );
                          })}
                        </Tr>
                      </Tbody>
                    );
                  })}
              {sortedWorkspaces.length === 0 && (
                <Tbody>
                  <Tr>
                    <Td colSpan={8} id="empty-state-cell">
                      <Bullseye>{emptyState}</Bullseye>
                    </Td>
                  </Tr>
                </Tbody>
              )}
            </Table>
          </div>
        </div>
        <Flex justifyContent={{ default: 'justifyContentSpaceBetween' }}>
          <FlexItem>
            <RefreshCounter
              interval={POLL_INTERVAL}
              onRefresh={refreshWorkspaces}
              onManualRefresh={() => setManualRefreshCount((count) => count + 1)}
            />
          </FlexItem>
          <FlexItem>
            <Pagination
              itemCount={sortedWorkspaces.length}
              widgetId="bottom-example"
              perPage={perPage}
              page={page}
              variant={PaginationVariant.bottom}
              isCompact
              onSetPage={onSetPage}
              onPerPageSelect={onPerPageSelect}
            />
          </FlexItem>
        </Flex>
      </>
    );
  },
);

WorkspaceTable.displayName = 'WorkspaceTable';

export default WorkspaceTable;
