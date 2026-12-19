import {
  ActivityRuleEntry,
  ImagePullPolicy,
  TolerationEntry,
  WorkspaceKindFormData,
  WorkspaceKindImagePort,
  WorkspaceKindPodConfigValue,
} from '~/app/types';
import {
  OptionsOptionLabel,
  OptionsOptionRedirect,
  OptionsPodConfigValue,
  OptionsRedirectMessageLevel,
  V1Beta1OptionRedirect,
  V1Beta1RedirectMessageLevel,
  V1Beta1WorkspaceKindPort,
  V1PullPolicy,
  V1ResourceList,
  V1Toleration,
  V1TolerationOperator,
  WorkspacekindsActivityRuleMatch,
  WorkspacekindsWorkspaceKindUpdate,
} from '~/generated/data-contracts';
import { PodResourceEntry } from './podConfig/WorkspaceKindFormResource';

export type PortErrors = {
  id?: string;
  displayName?: string;
  port?: string;
};

export const validatePort = (
  p: WorkspaceKindImagePort,
  index: number,
  allPorts: WorkspaceKindImagePort[],
  declaredPorts: V1Beta1WorkspaceKindPort[],
): PortErrors => {
  const errors: PortErrors = {};

  if (declaredPorts.length === 0) {
    errors.id = 'No ports are declared in the pod template';
  } else if (!p.id) {
    errors.id = 'Port ID is required';
  } else if (!declaredPorts.some((dp) => dp.id === p.id)) {
    errors.id = 'ID must reference a declared port';
  } else if (allPorts.some((op, j) => j !== index && op.id === p.id)) {
    errors.id = 'ID must be unique';
  }

  if (p.displayName) {
    const codePoints = Array.from(p.displayName).length;
    if (codePoints < 2) {
      errors.displayName = 'Display name must be at least 2 characters';
    } else if (codePoints > 64) {
      errors.displayName = 'Display name cannot exceed 64 characters';
    }
  }

  const portNum = p.port;
  if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
    errors.port = 'Port must be between 1 and 65535';
  } else if (allPorts.some((op, j) => j !== index && op.port === portNum)) {
    errors.port = 'Port number is already in use';
  }

  return errors;
};

// Simple ID generator to avoid PatternFly dependency in tests
export const generateUniqueId = (): string =>
  `id-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/explicit-module-boundary-types
export const isValidWorkspaceKindYaml = (data: any): boolean => {
  if (!data || typeof data !== 'object') {
    return false;
  }
  // Type assertion to access properties safely
  const obj = data as Record<string, unknown>;

  // Check required top-level properties
  if (
    obj.apiVersion !== 'kubeflow.org/v1beta1' ||
    obj.kind !== 'WorkspaceKind' ||
    typeof obj.metadata !== 'object' ||
    !obj.metadata ||
    typeof (obj.metadata as Record<string, unknown>).name !== 'string' ||
    typeof obj.spec !== 'object' ||
    !obj.spec
  ) {
    return false;
  }
  const spec = obj.spec as Record<string, unknown>;

  // Check spawner configuration
  if (
    typeof spec.spawner !== 'object' ||
    !spec.spawner ||
    typeof (spec.spawner as Record<string, unknown>).displayName !== 'string' ||
    typeof (spec.spawner as Record<string, unknown>).description !== 'string'
  ) {
    return false;
  }

  // Check podTemplate configuration
  if (typeof spec.podTemplate !== 'object' || !spec.podTemplate) {
    return false;
  }

  const podTemplate = spec.podTemplate as Record<string, unknown>;

  // Check options configuration
  if (
    podTemplate.ports !== undefined &&
    (!Array.isArray(podTemplate.ports) ||
      !podTemplate.ports.every((port: unknown) => {
        if (!port || typeof port !== 'object') {
          return false;
        }
        const declaration = port as Record<string, unknown>;
        return ['id', 'defaultDisplayName', 'protocol'].every(
          (field) => typeof declaration[field] === 'string',
        );
      }))
  ) {
    return false;
  }

  if (typeof podTemplate.options !== 'object' || !podTemplate.options) {
    return false;
  }

  const options = podTemplate.options as Record<string, unknown>;

  // Check imageConfig
  if (
    typeof options.imageConfig !== 'object' ||
    !options.imageConfig ||
    !Array.isArray((options.imageConfig as Record<string, unknown>).values)
  ) {
    return false;
  }

  // Check podConfig
  if (
    typeof options.podConfig !== 'object' ||
    !options.podConfig ||
    !Array.isArray((options.podConfig as Record<string, unknown>).values)
  ) {
    return false;
  }

  return true;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/explicit-module-boundary-types
export const isValidWorkspaceKindUpdate = (data: any): boolean => {
  if (!data || typeof data !== 'object') {
    return false;
  }
  const obj = data as Record<string, unknown>;

  if (typeof obj.revision !== 'string' || !obj.revision) {
    return false;
  }

  if (
    typeof obj.spawner !== 'object' ||
    !obj.spawner ||
    typeof (obj.spawner as Record<string, unknown>).displayName !== 'string' ||
    typeof (obj.spawner as Record<string, unknown>).description !== 'string'
  ) {
    return false;
  }

  if (typeof obj.podTemplate !== 'object' || !obj.podTemplate) {
    return false;
  }

  const podTemplate = obj.podTemplate as Record<string, unknown>;
  if (typeof podTemplate.options !== 'object' || !podTemplate.options) {
    return false;
  }

  const options = podTemplate.options as Record<string, unknown>;
  if (
    typeof options.imageConfig !== 'object' ||
    !options.imageConfig ||
    typeof options.podConfig !== 'object' ||
    !options.podConfig
  ) {
    return false;
  }

  return true;
};

export const emptyImage = {
  id: '',
  displayName: '',
  description: '',
  hidden: false,
  imagePullPolicy: ImagePullPolicy.IfNotPresent,
  labels: [] as OptionsOptionLabel[],
  image: '',
  ports: [] as WorkspaceKindImagePort[],
  redirect: {
    to: '',
  },
  restrictions: {
    deny: false,
  },
};

export const emptyPodConfig: OptionsPodConfigValue = {
  id: '',
  displayName: '',
  description: '',
  labels: [],
  hidden: false,
  redirect: {
    to: '',
  },
  restrictions: {
    deny: false,
  },
  podMetadata: {
    labels: {},
    annotations: {},
  },
  statefulSetMetadata: {
    labels: {},
    annotations: {},
  },
};

export const EMPTY_WORKSPACE_KIND_FORM_DATA = {
  properties: {
    displayName: '',
    description: '',
    deprecated: false,
    deprecationMessage: '',
    hidden: false,
    icon: { url: '' },
    logo: { url: '' },
  },
  imageConfig: {
    default: '',
    values: [],
  },
  podConfig: {
    default: '',
    values: [],
  },
  podTemplate: {
    podMetadata: {
      labels: {},
      annotations: {},
    },
    volumeMountPaths: {
      home: '',
    },
    extraVolumeMounts: [],
  },
  activityRules: [],
};
export const emptyToleration = (): TolerationEntry => ({
  id: generateUniqueId(),
  operator: V1TolerationOperator.TolerationOpEqual,
  key: '',
  value: '',
});

export const emptyActivityRule = (): ActivityRuleEntry => ({
  id: generateUniqueId(),
  config: {
    secondsSinceActive: 3600,
  },
  effect: {
    pauseWorkspace: true,
  },
});

type ActivityRuleMatcherKey = keyof WorkspacekindsActivityRuleMatch;

/**
 * Merges the matchLabels of every condition using the given matcher. Conditions are ANDed,
 * so merging preserves their meaning; matchExpressions are not represented.
 */
export const getActivityRuleMatchLabels = (
  match: WorkspacekindsActivityRuleMatch[] | undefined,
  matcher: ActivityRuleMatcherKey,
): Record<string, string> | undefined => {
  const merged = (match ?? []).reduce<Record<string, string>>(
    (acc, condition) => ({ ...acc, ...condition[matcher]?.selector.matchLabels }),
    {},
  );
  return Object.keys(merged).length > 0 ? merged : undefined;
};

/**
 * Builds an activity rule match list with at most one condition per matcher.
 * Returns undefined when no labels are given, making the rule a catch-all.
 */
export const buildActivityRuleMatch = (labels: {
  namespaceLabels?: Record<string, string>;
  podConfigLabels?: Record<string, string>;
}): WorkspacekindsActivityRuleMatch[] | undefined => {
  const { namespaceLabels, podConfigLabels } = labels;
  const match: WorkspacekindsActivityRuleMatch[] = [];
  if (namespaceLabels && Object.keys(namespaceLabels).length > 0) {
    match.push({ matchNamespace: { selector: { matchLabels: namespaceLabels } } });
  }
  if (podConfigLabels && Object.keys(podConfigLabels).length > 0) {
    match.push({ matchPodConfig: { selector: { matchLabels: podConfigLabels } } });
  }
  return match.length > 0 ? match : undefined;
};

export const formatSeconds = (seconds: number): string => {
  if (seconds >= 86400) {
    const days = Math.round((seconds / 86400) * 4) / 4;
    return `${days} day${days !== 1 ? 's' : ''}`;
  }
  if (seconds >= 3600) {
    const hours = Math.round((seconds / 3600) * 4) / 4;
    return `${hours} hour${hours !== 1 ? 's' : ''}`;
  }
  if (seconds >= 60) {
    const minutes = Math.round((seconds / 60) * 4) / 4;
    return `${minutes} minute${minutes !== 1 ? 's' : ''}`;
  }
  return `${seconds} second${seconds !== 1 ? 's' : ''}`;
};

export const REDIRECT_MESSAGE_LEVEL_OPTIONS = [
  { value: 'please choose', label: 'Select one', disabled: true },
  {
    value: OptionsRedirectMessageLevel.RedirectMessageLevelInfo,
    label: OptionsRedirectMessageLevel.RedirectMessageLevelInfo,
    disabled: false,
  },
  {
    value: OptionsRedirectMessageLevel.RedirectMessageLevelWarning,
    label: OptionsRedirectMessageLevel.RedirectMessageLevelWarning,
    disabled: false,
  },
  {
    value: OptionsRedirectMessageLevel.RedirectMessageLevelDanger,
    label: OptionsRedirectMessageLevel.RedirectMessageLevelDanger,
    disabled: false,
  },
];

export const REDIRECT_MESSAGE_ALLOWED_CHARS_REGEX = /^[\p{L}\p{M}\p{N}\-_.,'":?!@#%^*()~+/ ]*$/u;
export const REDIRECT_MESSAGE_ALLOWED_CHARS_MESSAGE =
  'Only letters (any language), numbers, spaces, and the characters - _ . , \' " : ? ! @ # % ^ * ( ) ~ + / are allowed';

export const getRedirectMessageError = (redirect?: OptionsOptionRedirect): string | undefined => {
  if (!redirect?.to || !redirect.message?.text) {
    return undefined;
  }
  const rawText = redirect.message.text;
  if (rawText.trim().length === 0) {
    return undefined;
  }
  if (!REDIRECT_MESSAGE_ALLOWED_CHARS_REGEX.test(rawText)) {
    return REDIRECT_MESSAGE_ALLOWED_CHARS_MESSAGE;
  }
  const runeLength = Array.from(rawText).length;
  if (runeLength < 2) {
    return 'Message text must be at least 2 characters.';
  }
  if (runeLength > 1024) {
    return 'Message text cannot exceed 1024 characters.';
  }
  return undefined;
};

export const normalizeRedirect = (
  redirect?: OptionsOptionRedirect,
): OptionsOptionRedirect | undefined => {
  if (!redirect?.to) {
    return undefined;
  }
  const rawText = redirect.message?.text;
  if (!rawText || rawText.trim().length === 0) {
    return {
      to: redirect.to,
    };
  }
  return {
    to: redirect.to,
    message: {
      level: redirect.message?.level || OptionsRedirectMessageLevel.RedirectMessageLevelInfo,
      text: rawText,
    },
  };
};

const convertRedirectToApi = (
  redirect: WorkspaceKindPodConfigValue['redirect'],
): V1Beta1OptionRedirect | undefined => {
  const normalized = normalizeRedirect(redirect);
  if (!normalized) {
    return undefined;
  }
  return {
    to: normalized.to,
    message: normalized.message
      ? {
          level: normalized.message.level as unknown as V1Beta1RedirectMessageLevel,
          text: normalized.message.text,
        }
      : undefined,
  };
};

export const convertFormDataToUpdate = (
  formData: WorkspaceKindFormData,
  original: WorkspacekindsWorkspaceKindUpdate,
): WorkspacekindsWorkspaceKindUpdate => ({
  ...original,
  activityRules: formData.activityRules?.map((rule) => ({
    config: rule.config,
    effect: rule.effect,
    match: rule.match,
  })),
  spawner: {
    displayName: formData.properties.displayName,
    description: formData.properties.description,
    deprecated: formData.properties.deprecated,
    deprecationMessage: formData.properties.deprecationMessage || undefined,
    hidden: formData.properties.hidden,
    icon: formData.properties.icon.configMap
      ? { configMap: formData.properties.icon.configMap }
      : { url: formData.properties.icon.url || undefined },
    logo: formData.properties.logo.configMap
      ? { configMap: formData.properties.logo.configMap }
      : { url: formData.properties.logo.url || undefined },
  },
  podTemplate: {
    ...original.podTemplate,
    ports: formData.podTemplate.ports ?? original.podTemplate.ports,
    podMetadata: {
      labels: formData.podTemplate.podMetadata.labels,
      annotations: formData.podTemplate.podMetadata.annotations,
    },
    volumeMountPaths: original.podTemplate.volumeMountPaths,
    activityProbe: formData.podTemplate.activityProbe,
    options: {
      imageConfig: {
        spawner: { default: formData.imageConfig.default },
        values: (formData.imageConfig.values ?? []).map((v) => {
          const originalValue = original.podTemplate.options.imageConfig.values.find(
            (ov) => ov.id === v.id,
          );
          return {
            id: v.id,
            redirect: convertRedirectToApi(v.redirect),
            spawner: {
              displayName: v.displayName,
              description: v.description || undefined,
              hidden: v.hidden,
              labels: v.labels?.map((l) => ({ key: l.key, value: l.value })),
            },
            spec: {
              ...originalValue?.spec,
              image: v.image ?? '',
              imagePullPolicy: (v.imagePullPolicy ??
                ImagePullPolicy.IfNotPresent) as unknown as V1PullPolicy,
              ports: (v.ports ?? []).map((p) => ({
                id: p.id,
                displayName: p.displayName || undefined,
                port: p.port,
              })),
            },
          };
        }),
      },
      podConfig: {
        spawner: { default: formData.podConfig.default },
        values: (formData.podConfig.values ?? []).map((v) => {
          const originalValue = original.podTemplate.options.podConfig.values.find(
            (ov) => ov.id === v.id,
          );
          return {
            id: v.id,
            redirect: convertRedirectToApi(v.redirect),
            spawner: {
              displayName: v.displayName,
              description: v.description || undefined,
              hidden: v.hidden,
              labels: v.labels?.map((l) => ({ key: l.key, value: l.value })),
            },
            spec: {
              ...originalValue?.spec,
              resources: v.resources
                ? {
                    requests: v.resources.requests as V1ResourceList,
                    limits: v.resources.limits as V1ResourceList,
                  }
                : undefined,
              nodeSelector: v.nodeSelector,
              tolerations: v.tolerations?.map(
                (t): V1Toleration => ({
                  operator: t.operator,
                  effect: t.effect,
                  key: t.key,
                  value: t.value,
                  tolerationSeconds: t.tolerationSeconds,
                }),
              ),
            },
          };
        }),
      },
    },
  },
});

// convert from k8s resource object {limits: {}, requests{}} to array of {type: '', limit: '', request: ''} for each type of resource (e.g. CPU, memory, nvidia.com/gpu)
export const getResources = (currConfig: WorkspaceKindPodConfigValue): PodResourceEntry[] => {
  const grouped = new Map<string, { request: string; limit: string }>([
    ['cpu', { request: '', limit: '' }],
    ['memory', { request: '', limit: '' }],
  ]);
  const { requests = {}, limits = {} } = currConfig.resources || {};
  const types = new Set([...Object.keys(requests), ...Object.keys(limits), 'cpu', 'memory']);
  types.forEach((type) => {
    const entry = grouped.get(type) || { request: '', limit: '' };
    if (type in requests) {
      entry.request = String(requests[type]);
    }
    if (type in limits) {
      entry.limit = String(limits[type]);
    }
    grouped.set(type, entry);
  });

  // Convert to UI-types with consistent IDs
  return Array.from(grouped.entries()).map(([type, { request, limit }]) => ({
    id:
      type === 'cpu'
        ? 'cpu-resource'
        : type === 'memory'
          ? 'memory-resource'
          : `${type}-${generateUniqueId()}`,
    type,
    request,
    limit,
  }));
};
