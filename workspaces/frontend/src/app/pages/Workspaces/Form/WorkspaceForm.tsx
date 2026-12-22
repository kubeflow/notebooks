import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@patternfly/react-core/dist/esm/components/Button';
import { Content } from '@patternfly/react-core/dist/esm/components/Content';
import { Flex, FlexItem } from '@patternfly/react-core/dist/esm/layouts/Flex';
import { PageSection } from '@patternfly/react-core/dist/esm/components/Page';
import {
  ProgressStep,
  ProgressStepper,
} from '@patternfly/react-core/dist/esm/components/ProgressStepper';
import { Stack, StackItem } from '@patternfly/react-core/dist/esm/layouts/Stack';
import {
  Drawer,
  DrawerContent,
  DrawerContentBody,
  DrawerHead,
  DrawerPanelBody,
  DrawerPanelContent,
} from '@patternfly/react-core/dist/esm/components/Drawer';
import { Title } from '@patternfly/react-core/dist/esm/components/Title';
import { useNotification } from 'mod-arch-core';
import useGenericObjectState from 'mod-arch-core/dist/utilities/useGenericObjectState';
import { useNotebookAPI } from '~/app/hooks/useNotebookAPI';
import {
  WorkspaceFormImageSelection,
  ImageSelectionFilterHandle,
} from '~/app/pages/Workspaces/Form/image/WorkspaceFormImageSelection';
import { WorkspaceFormKindSelection } from '~/app/pages/Workspaces/Form/kind/WorkspaceFormKindSelection';
import {
  WorkspaceFormPodConfigSelection,
  PodConfigSelectionFilterHandle,
} from '~/app/pages/Workspaces/Form/podConfig/WorkspaceFormPodConfigSelection';
import { WorkspaceFormPropertiesSelection } from '~/app/pages/Workspaces/Form/properties/WorkspaceFormPropertiesSelection';
import { WorkspaceFormData } from '~/app/types';
import usePodTemplateOptionsListValues from '~/app/hooks/usePodTemplateOptionsListValues';
import useWorkspaceFormData from '~/app/hooks/useWorkspaceFormData';
import useWorkspaceKinds from '~/app/hooks/useWorkspaceKinds';
import { useRedirectConfirmation } from '~/app/hooks/useRedirectConfirmation';
import useStorageClasses from '~/app/hooks/useStorageClasses';
import { useTypedNavigate } from '~/app/routerHelper';
import {
  ApiErrorEnvelope,
  OptionsImageConfigValue,
  OptionsPodConfigValue,
  WorkspacekindsWorkspaceKindListItem,
} from '~/generated/data-contracts';
import { extractErrorMessage } from '~/shared/api/apiUtils';
import { ErrorAlert } from '~/shared/components/ErrorAlert';
import { useWorkspaceFormLocationData } from '~/app/hooks/useWorkspaceFormLocationData';
import { LoadingSpinner } from '~/app/components/LoadingSpinner';
import { LoadError } from '~/app/components/LoadError';
import { submitFormData } from '~/app/pages/Workspaces/Form/submitHelper';
import { WorkspaceFormSummaryPanel } from '~/app/pages/Workspaces/Form/WorkspaceFormSummaryPanel';
import { WorkspaceFormRedirectConfirmModal } from '~/app/pages/Workspaces/Form/WorkspaceFormRedirectConfirmModal';
import { generateResourceName, validateDisplayName, validateName } from './helpers';
import { resolveContextualDefaultId } from './utils/filterDefaults';
import {
  buildDefaultHomeVolume,
  getDefaultHomeVolumeName,
  getNewVolumeError,
} from './utils/defaultHomeVolume';

enum WorkspaceFormSteps {
  KindSelection,
  ImageSelection,
  PodConfigSelection,
  Properties,
  Summary,
}

const stepDescriptions: { [key in WorkspaceFormSteps]?: string } = {
  [WorkspaceFormSteps.KindSelection]:
    'A workspace kind is a template for creating a workspace, which is an isolated area where you can work with models in your preferred IDE, such as Jupyter Notebook.',
  [WorkspaceFormSteps.ImageSelection]:
    'Select a workspace image and image version to use for the workspace. A workspace image is a container image that contains the software and dependencies needed to run a workspace.',
  [WorkspaceFormSteps.PodConfigSelection]:
    'Select a pod config to use for the workspace. A pod config is a configuration that defines the resources and settings for a workspace.',
  [WorkspaceFormSteps.Properties]: 'Configure properties for your workspace.',
  [WorkspaceFormSteps.Summary]:
    'Review your selections before submitting. Click any section to go back and modify it.',
};

const WorkspaceForm: React.FC = () => {
  const navigate = useTypedNavigate();
  const notification = useNotification();
  const { api } = useNotebookAPI();

  const { mode, namespace, workspaceName, workspaceKindName } = useWorkspaceFormLocationData();
  const [workspaceKinds, workspaceKindsLoaded, workspaceKindsError] = useWorkspaceKinds(namespace);
  const [initialFormData, initialFormDataLoaded, initialFormDataError] = useWorkspaceFormData({
    namespace,
    workspaceName,
    workspaceKindName,
    workspaceKinds,
    workspaceKindsLoaded,
    workspaceKindsError,
  });

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [currentStep, setCurrentStep] = useState(WorkspaceFormSteps.KindSelection);
  const [error, setError] = useState<string | ApiErrorEnvelope | null>(null);

  const [data, setData, resetData, replaceData] =
    useGenericObjectState<WorkspaceFormData>(initialFormData);

  const [allValuesData, allValuesLoaded, allValuesError] = usePodTemplateOptionsListValues({
    kindName: data.kind?.name,
    namespace,
    imageId: undefined,
  });

  // Re-fetches when imageId changes to get compatibility-filtered pod configs
  const [filteredValuesData, filteredValuesLoaded, filteredValuesError] =
    usePodTemplateOptionsListValues({
      kindName: data.kind?.name,
      namespace,
      imageId: data.imageConfig,
    });

  const effectivePodConfigDefaultId = useMemo(() => {
    if (
      !data.imageConfig ||
      !allValuesLoaded ||
      !filteredValuesLoaded ||
      !allValuesData ||
      !filteredValuesData
    ) {
      return undefined;
    }

    return resolveContextualDefaultId({
      allOptions: allValuesData.podConfig.values ?? [],
      contextualOptions: filteredValuesData.podConfig.values ?? [],
      defaultId: allValuesData.podConfig.default,
    });
  }, [data.imageConfig, allValuesLoaded, filteredValuesLoaded, allValuesData, filteredValuesData]);

  // Store original values for edit mode diff view
  const [originalData, setOriginalData] = useState<WorkspaceFormData | undefined>(undefined);

  const [displayNameError, setDisplayNameError] = useState<string | null>(null);
  const [resourceNameError, setResourceNameError] = useState<string | null>(null);
  const [isResourceNameEditing, setIsResourceNameEditing] = useState(false);
  const [isResourceNameManuallyEdited, setIsResourceNameManuallyEdited] = useState(false);
  // Refs for filter control
  const imageFilterControlRef = useRef<ImageSelectionFilterHandle>(null);
  const podConfigFilterControlRef = useRef<PodConfigSelectionFilterHandle>(null);
  const autoSelectedPodConfigRef = useRef<string | undefined>(undefined);
  // Id of a hidden pod config the user explicitly picked (e.g. via the "show hidden" filter).
  // Used so the compatibility-cleanup effect doesn't discard a deliberate choice.
  const userSelectedHiddenPodConfigRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!initialFormDataLoaded || mode === 'create') {
      return;
    }
    replaceData(initialFormData);
    // Store original values for diff comparison
    setOriginalData(initialFormData);
  }, [initialFormData, initialFormDataLoaded, mode, replaceData]);
  function resolveUsableDefault<
    T extends { id: string; hidden?: boolean; restrictions?: { deny?: boolean } },
  >(values: T[] | undefined, defaultId: string | undefined): string | undefined {
    if (!values) {
      return undefined;
    }
    const isUsable = (opt?: T) => !opt?.restrictions?.deny && !opt?.hidden;
    const defaultOption = values.find((v) => v.id === defaultId);

    if (defaultOption && isUsable(defaultOption)) {
      return defaultId;
    }

    const fallback = values.find((v) => isUsable(v));

    return fallback?.id;
  }

  // Apply the usable image default.
  useEffect(() => {
    if (!allValuesData || !allValuesLoaded || !data.kind) {
      return;
    }

    if (!data.imageConfig && allValuesData.imageConfig.default) {
      const resolved = resolveUsableDefault(
        allValuesData.imageConfig.values,
        allValuesData.imageConfig.default,
      );

      if (resolved) {
        setData('imageConfig', resolved);
      }
    }
  }, [allValuesData, allValuesLoaded, data.kind, data.imageConfig, setData]);

  // Apply the PodConfig default after image-context filtering.
  useEffect(() => {
    if (
      !data.kind ||
      !data.imageConfig ||
      !filteredValuesLoaded ||
      !filteredValuesData ||
      data.podConfig ||
      !effectivePodConfigDefaultId
    ) {
      return;
    }

    autoSelectedPodConfigRef.current = effectivePodConfigDefaultId;
    setData('podConfig', effectivePodConfigDefaultId);
  }, [
    data.kind,
    data.imageConfig,
    data.podConfig,
    filteredValuesLoaded,
    filteredValuesData,
    effectivePodConfigDefaultId,
    setData,
  ]);

  // Clear incompatible PodConfig selections and auto-selected defaults
  // that are no longer valid in the selected image context.
  useEffect(() => {
    if (!filteredValuesLoaded || !filteredValuesData || !data.podConfig) {
      return;
    }

    const podConfigOptions = filteredValuesData.podConfig.values ?? [];
    const current = podConfigOptions.find((pc) => pc.id === data.podConfig);

    const isAutoSelected = autoSelectedPodConfigRef.current === data.podConfig;
    const isEffectiveDefault = effectivePodConfigDefaultId === data.podConfig;

    const isUserSelectedHidden =
      !!current?.hidden && userSelectedHiddenPodConfigRef.current === current.id;

    const canKeepHidden =
      !current?.hidden || isUserSelectedHidden || (isAutoSelected && isEffectiveDefault);

    const shouldClear = !current || !canKeepHidden || (isAutoSelected && !isEffectiveDefault);

    if (shouldClear) {
      autoSelectedPodConfigRef.current = undefined;
      userSelectedHiddenPodConfigRef.current = undefined;
      setData('podConfig', undefined);
    }
  }, [
    filteredValuesData,
    filteredValuesLoaded,
    data.podConfig,
    effectivePodConfigDefaultId,
    setData,
  ]);

  // Offer a default home volume once per kind selection, so a removed one stays removed.
  const { storageClasses } = useStorageClasses(namespace);
  const isDefaultVolumeOfferedRef = useRef(false);
  useEffect(() => {
    const storageClass = storageClasses.find((sc) => sc.canUse);
    if (mode !== 'create' || !data.kind || !storageClass || isDefaultVolumeOfferedRef.current) {
      return;
    }
    isDefaultVolumeOfferedRef.current = true;
    if (data.properties.homeVolume) {
      return;
    }
    setData('properties', {
      ...data.properties,
      homeVolume: buildDefaultHomeVolume(
        data.properties.name,
        storageClass.name,
        data.kind.podTemplate.volumeMountPaths.home,
      ),
    });
  }, [mode, data.kind, data.properties, storageClasses, setData]);

  // The default volume name follows the workspace name until the user edits it.
  useEffect(() => {
    const { homeVolume, name } = data.properties;
    if (!homeVolume?.newPvc || homeVolume.newPvc.isNameCustom) {
      return;
    }
    const pvcName = getDefaultHomeVolumeName(name);
    if (homeVolume.pvcName !== pvcName) {
      setData('properties', { ...data.properties, homeVolume: { ...homeVolume, pvcName } });
    }
  }, [data.properties, setData]);

  const isHomeVolumeValid = useMemo(() => {
    const { homeVolume, volumes } = data.properties;
    return !!homeVolume && !getNewVolumeError(homeVolume, new Set(volumes.map((v) => v.pvcName)));
  }, [data.properties]);

  const onDisplayNameChange = useCallback(
    (value: string) => {
      setDisplayNameError(validateDisplayName(value));
      // The resource name is immutable once a workspace exists, so it must never be
      // re-derived from display name edits in update mode.
      if (mode === 'update' || isResourceNameManuallyEdited) {
        setData('properties', { ...data.properties, displayName: value });
        return;
      }
      if (!value.trim()) {
        setResourceNameError(null);
        setData('properties', { ...data.properties, displayName: value, name: '' });
        return;
      }
      const generatedName = generateResourceName(value);
      setResourceNameError(validateName(generatedName));
      setData('properties', { ...data.properties, displayName: value, name: generatedName });
    },
    [setData, data.properties, isResourceNameManuallyEdited, mode],
  );

  // Surrounding whitespace never affects the generated resource name, so trimming on blur
  // must not regenerate it (which would also re-roll its random suffix).
  const onDisplayNameBlur = useCallback(() => {
    const displayName = data.properties.displayName.trim();
    setDisplayNameError(validateDisplayName(displayName));
    setData('properties', { ...data.properties, displayName });
  }, [setData, data.properties]);

  const onStartResourceNameEdit = useCallback(() => {
    setIsResourceNameEditing(true);
  }, []);

  const onResourceNameChange = useCallback(
    (value: string) => {
      setResourceNameError(validateName(value));
      setIsResourceNameManuallyEdited(true);
      setData('properties', { ...data.properties, name: value });
    },
    [setData, data.properties],
  );

  const getStepVariant = useCallback(
    (step: WorkspaceFormSteps) => {
      if (step > currentStep) {
        return 'pending';
      }
      if (step < currentStep) {
        return 'success';
      }
      return 'info';
    },
    [currentStep],
  );

  const isStepValid = useCallback(
    (step: WorkspaceFormSteps) => {
      switch (step) {
        case WorkspaceFormSteps.KindSelection:
          return !!data.kind;
        case WorkspaceFormSteps.ImageSelection:
          return !!data.imageConfig;
        case WorkspaceFormSteps.PodConfigSelection:
          return !!data.podConfig;
        case WorkspaceFormSteps.Properties:
          return (
            !!data.properties.displayName.trim() &&
            !displayNameError &&
            !!data.properties.name.trim() &&
            !resourceNameError &&
            isHomeVolumeValid
          );
        case WorkspaceFormSteps.Summary:
          return (
            !!data.kind &&
            !!data.imageConfig &&
            !!data.podConfig &&
            !!data.properties.displayName.trim() &&
            !displayNameError &&
            !!data.properties.name.trim() &&
            !resourceNameError &&
            isHomeVolumeValid
          );
        default:
          return false;
      }
    },
    [
      data.kind,
      data.imageConfig,
      data.podConfig,
      data.properties.displayName,
      data.properties.name,
      isHomeVolumeValid,
      displayNameError,
      resourceNameError,
    ],
  );

  const previousStep = useCallback(() => {
    const newStep = currentStep - 1;
    setCurrentStep(newStep);
  }, [currentStep]);

  const navigateToStep = useCallback((step: number) => {
    setCurrentStep(step);
  }, []);

  const canGoToPreviousStep = useMemo(() => currentStep > 0, [currentStep]);

  const isCurrentStepValid = useMemo(() => isStepValid(currentStep), [isStepValid, currentStep]);

  const selectedImage = useMemo(
    () => allValuesData?.imageConfig.values?.find((image) => image.id === data.imageConfig),
    [allValuesData, data.imageConfig],
  );

  const selectedPodConfig = useMemo(
    () =>
      (filteredValuesData ?? allValuesData)?.podConfig.values?.find(
        (podConfig) => podConfig.id === data.podConfig,
      ),
    [filteredValuesData, allValuesData, data.podConfig],
  );

  const handleKindSelect = useCallback(
    (kind: WorkspacekindsWorkspaceKindListItem | undefined) => {
      if (!kind) {
        return;
      }
      if (mode === 'create') {
        autoSelectedPodConfigRef.current = undefined;
        userSelectedHiddenPodConfigRef.current = undefined;
        isDefaultVolumeOfferedRef.current = false;

        resetData();
        setData('kind', kind);
        setDisplayNameError(null);
        setResourceNameError(null);
        setIsResourceNameEditing(false);
        setIsResourceNameManuallyEdited(false);
      }
    },
    [mode, resetData, setData],
  );

  const handleImageSelect = useCallback(
    (image: OptionsImageConfigValue | undefined) => {
      if (image) {
        if (image.hidden || image.redirect !== undefined) {
          imageFilterControlRef.current?.adaptFiltersForImage(image);
        }
        setData('imageConfig', image.id);
      } else {
        setData('imageConfig', undefined);
      }
    },
    [setData],
  );

  const handlePodConfigSelect = useCallback(
    (podConfig: OptionsPodConfigValue | undefined) => {
      autoSelectedPodConfigRef.current = undefined;
      if (podConfig) {
        if (podConfig.hidden || podConfig.redirect !== undefined) {
          podConfigFilterControlRef.current?.adaptFiltersForPodConfig(podConfig);
        }
        userSelectedHiddenPodConfigRef.current = podConfig.hidden ? podConfig.id : undefined;
        setData('podConfig', podConfig.id);
      } else {
        userSelectedHiddenPodConfigRef.current = undefined;
        setData('podConfig', undefined);
      }
    },
    [setData],
  );

  const advanceStep = useCallback(() => {
    setCurrentStep((prev) => prev + 1);
  }, []);

  const {
    redirectInfo: currentStepRedirectInfo,
    isModalOpen: redirectConfirmModalOpen,
    openModal: openRedirectModal,
    handleApplyRedirect,
    handleContinueWithWarning,
    closeModal: closeRedirectModal,
  } = useRedirectConfirmation({
    currentStep,
    imageStep: WorkspaceFormSteps.ImageSelection,
    podConfigStep: WorkspaceFormSteps.PodConfigSelection,
    selectedImage,
    selectedPodConfig,
    allImageOptions: allValuesData?.imageConfig.values ?? [],
    allPodConfigOptions: (filteredValuesData ?? allValuesData)?.podConfig.values ?? [],
    onImageSelect: handleImageSelect,
    onPodConfigSelect: handlePodConfigSelect,
    onAdvanceStep: advanceStep,
  });

  const nextStep = useCallback(() => {
    if (currentStepRedirectInfo.needsConfirmation) {
      openRedirectModal();
      return;
    }
    setCurrentStep(currentStep + 1);
  }, [currentStep, currentStepRedirectInfo, openRedirectModal]);

  const canGoToNextStep = useMemo(
    () => currentStep < Object.keys(WorkspaceFormSteps).length / 2 - 1,
    [currentStep],
  );

  const canSubmit = useMemo(
    () => !isSubmitting && !canGoToNextStep && isCurrentStepValid,
    [canGoToNextStep, isSubmitting, isCurrentStepValid],
  );

  const handleSubmit = useCallback(async () => {
    setIsSubmitting(true);
    setError(null);

    try {
      await submitFormData({ mode, data, api, namespace });
      navigate('workspaces');
      notification.success(
        `Workspace '${data.properties.displayName || data.properties.name}' ${mode === 'create' ? 'created' : 'updated'} successfully`,
      );
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setIsSubmitting(false);
    }
  }, [data, mode, navigate, api, namespace, notification]);

  const cancel = useCallback(() => {
    navigate('workspaces');
  }, [navigate]);

  // Get original values for edit mode diff
  const originalImage = useMemo(
    () =>
      allValuesData?.imageConfig.values?.find((image) => image.id === originalData?.imageConfig),
    [allValuesData, originalData?.imageConfig],
  );

  const originalPodConfig = useMemo(
    () =>
      allValuesData?.podConfig.values?.find(
        (podConfig) => podConfig.id === originalData?.podConfig,
      ),
    [allValuesData, originalData?.podConfig],
  );

  if (initialFormDataError) {
    return <LoadError title="Failed to load workspace data" error={initialFormDataError} />;
  }

  if (!initialFormDataLoaded) {
    return <LoadingSpinner />;
  }

  const summaryPanelProps = {
    mode,
    selectedKind: data.kind,
    selectedImage,
    selectedPodConfig,
    selectedImageId: data.imageConfig,
    selectedPodConfigId: data.podConfig,
    properties: data.properties,
    currentStep,
    onNavigateToStep: navigateToStep,
    onSelectImage: handleImageSelect,
    onSelectPodConfig: handlePodConfigSelect,
    imageValues: allValuesData?.imageConfig.values ?? [],
    podConfigValues: allValuesData?.podConfig.values ?? [],
    originalKind: originalData?.kind,
    originalImage,
    originalPodConfig,
    originalImageId: originalData?.imageConfig,
    originalPodConfigId: originalData?.podConfig,
    originalProperties: originalData?.properties,
  };

  const panelContent = (
    <DrawerPanelContent>
      <DrawerHead>
        <Title headingLevel="h1">Summary</Title>
      </DrawerHead>
      <DrawerPanelBody className="workspace-form__drawer-panel-body">
        <WorkspaceFormSummaryPanel {...summaryPanelProps} />
      </DrawerPanelBody>
    </DrawerPanelContent>
  );

  return (
    <Drawer isInline isExpanded={currentStep !== WorkspaceFormSteps.Summary}>
      <DrawerContent
        panelContent={currentStep !== WorkspaceFormSteps.Summary ? panelContent : undefined}
      >
        <DrawerContentBody>
          <Flex
            direction={{ default: 'column' }}
            flexWrap={{ default: 'nowrap' }}
            className="workspace-form__full-height"
          >
            <FlexItem>
              <PageSection>
                <Stack hasGutter>
                  <Flex direction={{ default: 'column' }} rowGap={{ default: 'rowGapXl' }}>
                    <FlexItem>
                      <Content>
                        <h1 data-testid="workspace-form-title">
                          {mode === 'create' ? 'Create workspace' : `Edit ${workspaceName}`}
                        </h1>
                        <p>{stepDescriptions[currentStep]}</p>
                      </Content>
                    </FlexItem>
                    <FlexItem>
                      <ProgressStepper
                        aria-label="Workspace form stepper"
                        data-testid="workspace-form-stepper"
                      >
                        <ProgressStep
                          variant={getStepVariant(WorkspaceFormSteps.KindSelection)}
                          isCurrent={currentStep === WorkspaceFormSteps.KindSelection}
                          id="kind-selection-step"
                          titleId="kind-selection-step-title"
                          aria-label="Kind selection step"
                        >
                          Workspace Kind
                        </ProgressStep>
                        <ProgressStep
                          variant={getStepVariant(WorkspaceFormSteps.ImageSelection)}
                          isCurrent={currentStep === WorkspaceFormSteps.ImageSelection}
                          id="image-selection-step"
                          titleId="image-selection-step-title"
                          aria-label="Image selection step"
                        >
                          Image
                        </ProgressStep>
                        <ProgressStep
                          variant={getStepVariant(WorkspaceFormSteps.PodConfigSelection)}
                          isCurrent={currentStep === WorkspaceFormSteps.PodConfigSelection}
                          id="pod-config-selection-step"
                          titleId="pod-config-selection-step-title"
                          aria-label="Pod config selection step"
                        >
                          Pod Config
                        </ProgressStep>
                        <ProgressStep
                          variant={getStepVariant(WorkspaceFormSteps.Properties)}
                          isCurrent={currentStep === WorkspaceFormSteps.Properties}
                          id="properties-step"
                          titleId="properties-step-title"
                          aria-label="Properties step"
                        >
                          Properties
                        </ProgressStep>
                        <ProgressStep
                          variant={getStepVariant(WorkspaceFormSteps.Summary)}
                          isCurrent={currentStep === WorkspaceFormSteps.Summary}
                          id="summary-step"
                          titleId="summary-step-title"
                          aria-label="Summary step"
                        >
                          Summary
                        </ProgressStep>
                      </ProgressStepper>
                    </FlexItem>
                  </Flex>
                </Stack>
              </PageSection>
            </FlexItem>
            <FlexItem flex={{ default: 'flex_1' }} className="workspace-form__main-content">
              <PageSection className="workspace-form__full-height" isFilled>
                <Stack hasGutter>
                  {error && (
                    <StackItem>
                      <ErrorAlert
                        title={`Failed to ${mode === 'create' ? 'create' : 'edit'} workspace`}
                        content={error}
                        testId="workspace-form-error"
                      />
                    </StackItem>
                  )}
                  <StackItem isFilled>
                    {currentStep === WorkspaceFormSteps.KindSelection && (
                      <WorkspaceFormKindSelection
                        mode={mode}
                        workspaceKinds={workspaceKinds}
                        workspaceKindsLoaded={workspaceKindsLoaded}
                        workspaceKindsError={workspaceKindsError}
                        selectedKind={data.kind}
                        onSelect={handleKindSelect}
                      />
                    )}
                    {currentStep === WorkspaceFormSteps.ImageSelection &&
                      (allValuesError ? (
                        <LoadError title="Failed to load image options" error={allValuesError} />
                      ) : !allValuesLoaded ? (
                        <LoadingSpinner />
                      ) : (
                        <WorkspaceFormImageSelection
                          selectedImage={selectedImage}
                          onSelect={handleImageSelect}
                          images={allValuesData?.imageConfig.values ?? []}
                          defaultImageId={allValuesData?.imageConfig.default}
                          filterControlRef={imageFilterControlRef}
                        />
                      ))}
                    {currentStep === WorkspaceFormSteps.PodConfigSelection &&
                      (filteredValuesError || allValuesError ? (
                        <LoadError
                          title="Failed to load pod config options"
                          error={(filteredValuesError ?? allValuesError)!}
                        />
                      ) : !filteredValuesLoaded ? (
                        <LoadingSpinner />
                      ) : (
                        <WorkspaceFormPodConfigSelection
                          selectedPodConfig={selectedPodConfig}
                          onSelect={handlePodConfigSelect}
                          podConfigs={filteredValuesData?.podConfig.values ?? []}
                          defaultPodConfigId={effectivePodConfigDefaultId}
                          filterControlRef={podConfigFilterControlRef}
                        />
                      ))}
                    {currentStep === WorkspaceFormSteps.Properties && (
                      <WorkspaceFormPropertiesSelection
                        mode={mode}
                        namespace={namespace}
                        selectedProperties={data.properties}
                        onSelect={(properties) => setData('properties', properties)}
                        homeVolumeMountPath={data.kind?.podTemplate.volumeMountPaths.home}
                        displayNameError={displayNameError}
                        onDisplayNameChange={onDisplayNameChange}
                        onDisplayNameBlur={onDisplayNameBlur}
                        resourceNameError={resourceNameError}
                        isResourceNameEditing={isResourceNameEditing}
                        onStartResourceNameEdit={onStartResourceNameEdit}
                        onResourceNameChange={onResourceNameChange}
                        workspaceName={workspaceName}
                      />
                    )}
                    {currentStep === WorkspaceFormSteps.Summary && (
                      <WorkspaceFormSummaryPanel {...summaryPanelProps} compact />
                    )}
                  </StackItem>
                </Stack>
              </PageSection>
            </FlexItem>
            <FlexItem>
              <PageSection>
                <Flex>
                  <FlexItem>
                    <Button
                      variant="secondary"
                      ouiaId="Secondary"
                      onClick={previousStep}
                      isDisabled={!canGoToPreviousStep}
                      data-testid="previous-button"
                    >
                      Previous
                    </Button>
                  </FlexItem>
                  <FlexItem>
                    {canGoToNextStep ? (
                      <Button
                        variant="primary"
                        ouiaId="Primary"
                        onClick={nextStep}
                        isDisabled={!isCurrentStepValid}
                        data-testid="next-button"
                      >
                        Next
                      </Button>
                    ) : (
                      <Button
                        variant="primary"
                        ouiaId="Primary"
                        onClick={handleSubmit}
                        isDisabled={!canSubmit}
                        data-testid="submit-button"
                      >
                        {mode === 'create' ? 'Create' : 'Save'}
                      </Button>
                    )}
                  </FlexItem>
                  <FlexItem>
                    <Button variant="link" onClick={cancel} data-testid="cancel-button">
                      Cancel
                    </Button>
                  </FlexItem>
                </Flex>
              </PageSection>
            </FlexItem>
          </Flex>
        </DrawerContentBody>
      </DrawerContent>
      {currentStepRedirectInfo.needsConfirmation && (
        <WorkspaceFormRedirectConfirmModal
          isOpen={redirectConfirmModalOpen}
          onClose={closeRedirectModal}
          onApplyRedirect={handleApplyRedirect}
          onContinue={handleContinueWithWarning}
          optionType={currentStepRedirectInfo.optionType}
          selectedOption={currentStepRedirectInfo.selectedOption}
          redirectChain={currentStepRedirectInfo.redirectChain}
          finalTarget={currentStepRedirectInfo.finalTarget}
          cycleDetected={currentStepRedirectInfo.cycleDetected}
        />
      )}
    </Drawer>
  );
};

export { WorkspaceForm };
