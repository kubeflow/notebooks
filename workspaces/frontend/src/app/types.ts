import {
  OptionsImageConfigValue,
  OptionsPodConfigValue,
  V1Beta1WorkspaceKindAsset,
  V1Beta1ActivityProbe,
  V1Beta1WorkspaceKindPort,
  WorkspacekindsActivityRule,
  WorkspacekindsPodMetadata,
  WorkspacekindsPodVolumeMountPaths,
  WorkspacekindsWorkspaceKindListItem,
  WorkspacesPodSecretMount,
  WorkspacesPodMetadataMutate,
  WorkspacesPodTemplateOptionsMutate,
  WorkspacesPodVolumeMount,
  V1Toleration,
  WorkspacesWorkspaceListItem,
  V1Beta1FilterRule,
} from '~/generated/data-contracts';

export interface WorkspaceColumnDefinition {
  name: string;
  label: string;
  id: string;
}
export interface WorkspaceKindsColumns {
  name: WorkspaceColumnDefinition;
  description: WorkspaceColumnDefinition;
  deprecated: WorkspaceColumnDefinition;
  numberOfWorkspaces: WorkspaceColumnDefinition;
}

export type WorkspaceFormMode = 'create' | 'update';

// Utility type that adds isAttached to any base type
type WithAttached<T> = T & { isAttached?: boolean };

export type WorkspacesPodSecretMountValue = WithAttached<WorkspacesPodSecretMount>;

/** A volume that does not exist yet. Its PVC is created when the workspace is submitted. */
export interface NewPvcDraft {
  storageClassName: string;
  storageSize: string;
  isNameCustom: boolean;
}

export type WorkspacesPodVolumeMountValue = WithAttached<WorkspacesPodVolumeMount> & {
  newPvc?: NewPvcDraft;
};

export interface WorkspaceFormProperties {
  displayName: string;
  name: string;
  homeVolume: WorkspacesPodVolumeMountValue | undefined;
  volumes: WorkspacesPodVolumeMountValue[];
  secrets: WorkspacesPodSecretMountValue[];
}

export interface WorkspaceFormData {
  revision: string;
  originalDisplayName: string | undefined;
  podMetadata: WorkspacesPodMetadataMutate;
  kind: WorkspacekindsWorkspaceKindListItem | undefined;
  imageConfig: WorkspacesPodTemplateOptionsMutate['imageConfig'] | undefined;
  podConfig: WorkspacesPodTemplateOptionsMutate['podConfig'] | undefined;
  properties: WorkspaceFormProperties;
}

export interface WorkspaceCountPerOption {
  count: number;
  countByNamespace: Record<WorkspacesWorkspaceListItem['namespace'], number>;
}

export interface WorkspaceKindProperties {
  displayName: string;
  description: string;
  deprecated: boolean;
  deprecationMessage: string;
  hidden: boolean;
  icon: V1Beta1WorkspaceKindAsset;
  logo: V1Beta1WorkspaceKindAsset;
}

export interface WorkspaceKindImageConfigValue extends OptionsImageConfigValue {
  imagePullPolicy?: ImagePullPolicy.IfNotPresent | ImagePullPolicy.Always | ImagePullPolicy.Never;
  ports?: WorkspaceKindImagePort[];
  image?: string;
}

export enum ImagePullPolicy {
  IfNotPresent = 'IfNotPresent',
  Always = 'Always',
  Never = 'Never',
}

export interface WorkspaceKindImagePort {
  id: string;
  displayName: string;
  port: number;
  protocol: 'HTTP'; // ONLY HTTP is supported at the moment, per https://github.com/thesuperzapper/kubeflow-notebooks-v2-design/blob/main/crds/workspace-kind.yaml#L275
}
export interface TolerationEntry extends V1Toleration {
  id: string;
}

export interface WorkspaceKindPodConfigValue extends OptionsPodConfigValue {
  resources?: {
    requests: {
      [key: string]: string;
    };
    limits: {
      [key: string]: string;
    };
  };
  nodeSelector?: Record<string, string>;
  tolerations?: TolerationEntry[];
}

export interface WorkspaceKindImageConfigData {
  default: string;
  values?: WorkspaceKindImageConfigValue[];
}

export interface WorkspaceKindPodConfigData {
  default: string;
  values?: WorkspaceKindPodConfigValue[];
}
export interface WorkspaceKindPodTemplateData {
  podMetadata: WorkspacekindsPodMetadata;
  volumeMountPaths: WorkspacekindsPodVolumeMountPaths;
  activityProbe?: V1Beta1ActivityProbe;
  extraVolumeMounts?: WorkspacesPodVolumeMount[];
  ports?: V1Beta1WorkspaceKindPort[];
}

export interface ActivityRuleEntry extends WorkspacekindsActivityRule {
  id: string;
}

export interface FilterRuleEntry extends V1Beta1FilterRule {
  /** Stable UI identity; excluded from API and YAML serialization. */
  id: string;
}

export interface WorkspaceKindFormData {
  properties: WorkspaceKindProperties;
  imageConfig: WorkspaceKindImageConfigData;
  podConfig: WorkspaceKindPodConfigData;
  podTemplate: WorkspaceKindPodTemplateData;
  activityRules?: ActivityRuleEntry[];
  filterRules?: FilterRuleEntry[];
}
