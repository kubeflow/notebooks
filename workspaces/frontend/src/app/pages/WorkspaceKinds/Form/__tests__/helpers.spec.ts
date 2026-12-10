import yaml from 'js-yaml';
import {
  buildActivityRuleMatch,
  getResources,
  convertFormDataToUpdate,
  formatSeconds,
  getActivityRuleMatchLabels,
  getRedirectMessageError,
  normalizeRedirect,
  REDIRECT_MESSAGE_ALLOWED_CHARS_MESSAGE,
  validatePort,
} from '~/app/pages/WorkspaceKinds/Form/helpers';
import { convertToFormData } from '~/app/pages/WorkspaceKinds/Form/WorkspaceKindForm';

jest.mock('monaco-yaml', () => ({
  configureMonacoYaml: jest.fn(),
}));
import { mockPodConfig } from '~/__mocks__/mockResources';
import {
  WorkspaceKindFormData,
  WorkspaceKindImagePort,
  WorkspaceKindPodConfigValue,
  ImagePullPolicy,
} from '~/app/types';
import {
  WorkspacekindsWorkspaceKindUpdate,
  V1Beta1FilterRuleScope,
  V1Beta1WorkspaceKindAssetMediaType,
  V1LabelSelectorOperator,
  V1PullPolicy,
  V1ResourceList,
  WorkspacekindsActivityRuleMatch,
  OptionsOptionRedirect,
  OptionsRedirectMessageLevel,
  V1Beta1RedirectMessageLevel,
  V1Beta1ImagePortProtocol,
  V1Beta1WorkspaceKindPort,
} from '~/generated/data-contracts';

const buildMockApiUpdate = (
  overrides?: Partial<WorkspacekindsWorkspaceKindUpdate>,
): WorkspacekindsWorkspaceKindUpdate => ({
  revision: 'rev-1',
  spawner: {
    displayName: 'Test WK',
    description: 'A test workspace kind',
    deprecated: false,
    deprecationMessage: '',
    hidden: false,
    icon: { url: 'https://example.com/icon.png' },
    logo: { url: 'https://example.com/logo.png' },
  },
  podTemplate: {
    options: {
      imageConfig: {
        spawner: { default: 'img-1' },
        values: [
          {
            id: 'img-1',
            spawner: {
              displayName: 'Image One',
              description: 'First image',
              hidden: false,
              labels: [{ key: 'lang', value: 'python' }],
            },
            spec: {
              image: 'registry.io/img:v1',
              imagePullPolicy: V1PullPolicy.PullIfNotPresent,
              ports: [{ id: 'http', port: 8888, displayName: 'HTTP' }],
            },
          },
        ],
      },
      podConfig: {
        spawner: { default: 'pod-1' },
        values: [
          {
            id: 'pod-1',
            spawner: {
              displayName: 'Pod One',
              description: 'First pod config',
              hidden: false,
              labels: [{ key: 'size', value: 'small' }],
            },
            spec: {
              resources: {
                requests: { cpu: '1', memory: '2Gi' } as unknown as V1ResourceList,
                limits: { cpu: '2', memory: '4Gi' } as unknown as V1ResourceList,
              },
              nodeSelector: { 'kubernetes.io/os': 'linux' },
            },
          },
        ],
      },
    },
    podMetadata: {
      labels: { app: 'test' },
      annotations: { note: 'test-annotation' },
    },
    podSpec: {
      mainContainer: {},
    },
    ports: [{ id: 'http', defaultDisplayName: 'HTTP', protocol: 'HTTP' as never }],
    serviceAccount: {
      clusterRoles: [{ name: 'kubeflow-edit' }],
    },
    volumeMountPaths: { home: '/home/jovyan' },
  },
  ...overrides,
});

const buildMockFormData = (overrides?: Partial<WorkspaceKindFormData>): WorkspaceKindFormData => ({
  properties: {
    displayName: 'Test WK',
    description: 'A test workspace kind',
    deprecated: false,
    deprecationMessage: '',
    hidden: false,
    icon: { url: 'https://example.com/icon.png' },
    logo: { url: 'https://example.com/logo.png' },
  },
  imageConfig: {
    default: 'img-1',
    values: [
      {
        id: 'img-1',
        displayName: 'Image One',
        description: 'First image',
        hidden: false,
        labels: [{ key: 'lang', value: 'python' }],
        image: 'registry.io/img:v1',
        imagePullPolicy: ImagePullPolicy.IfNotPresent,
        ports: [{ id: 'http', port: 8888, displayName: 'HTTP', protocol: 'HTTP' as const }],
        restrictions: { deny: false },
      },
    ],
  },
  podConfig: {
    default: 'pod-1',
    values: [
      {
        id: 'pod-1',
        displayName: 'Pod One',
        description: 'First pod config',
        hidden: false,
        labels: [{ key: 'size', value: 'small' }],
        resources: {
          requests: { cpu: '1', memory: '2Gi' },
          limits: { cpu: '2', memory: '4Gi' },
        },
        nodeSelector: { 'kubernetes.io/os': 'linux' },
        restrictions: { deny: false },
        podMetadata: { labels: {}, annotations: {} },
        statefulSetMetadata: { labels: {}, annotations: {} },
      },
    ],
  },
  podTemplate: {
    podMetadata: {
      labels: { app: 'test' },
      annotations: { note: 'test-annotation' },
    },
    volumeMountPaths: { home: '/home/jovyan' },
    activityProbe: {
      probeIntervalSeconds: 3600,
      podExec: { script: '#!/usr/bin/env bash\nexit 0' },
    },
  },
  ...overrides,
});

describe('getResources', () => {
  it('should convert k8s resource object to PodResourceEntry array with correct structure', () => {
    const result = getResources(mockPodConfig);
    expect(result).toHaveLength(3);

    const cpu = result.find((r) => r.type === 'cpu');
    expect(cpu).toBeDefined();
    expect(cpu).toEqual({
      id: 'cpu-resource',
      type: 'cpu',
      request: '8000m',
      limit: '',
    });

    const memory = result.find((r) => r.type === 'memory');
    expect(memory).toBeDefined();
    expect(memory).toEqual({
      id: 'memory-resource',
      type: 'memory',
      request: '2Gi',
      limit: '',
    });

    // Check custom GPU resource
    const gpu = result.find((r) => r.type === 'nvidia.com/gpu');
    expect(gpu).toBeDefined();
    expect(gpu?.type).toBe('nvidia.com/gpu');
    expect(gpu?.request).toBe('');
    expect(gpu?.limit).toBe('2');
    expect(gpu?.id).toMatch(/nvidia\.com\/gpu-/);
  });

  it('should handle empty or missing resources and return default CPU and memory entries', () => {
    const emptyConfig: WorkspaceKindPodConfigValue = {
      id: 'test-config',
      displayName: 'Test Config',
      description: 'Test Description',
      labels: [],
      hidden: false,
      restrictions: { deny: false },
      podMetadata: { labels: {}, annotations: {} },
      statefulSetMetadata: { labels: {}, annotations: {} },
    };

    const result = getResources(emptyConfig);

    // Should return CPU and memory with empty values
    expect(result).toHaveLength(2);

    const cpu = result.find((r) => r.type === 'cpu');
    expect(cpu).toEqual({
      id: 'cpu-resource',
      type: 'cpu',
      request: '',
      limit: '',
    });

    const memory = result.find((r) => r.type === 'memory');
    expect(memory).toEqual({
      id: 'memory-resource',
      type: 'memory',
      request: '',
      limit: '',
    });
  });
});

describe('convertFormDataToUpdate', () => {
  it('should preserve spawner properties from form data', () => {
    const formData = buildMockFormData();
    const original = buildMockApiUpdate();

    const result = convertFormDataToUpdate(formData, original);

    expect(result.revision).toBe('rev-1');
    expect(result.spawner.displayName).toBe('Test WK');
    expect(result.spawner.description).toBe('A test workspace kind');
    expect(result.spawner.deprecated).toBe(false);
    expect(result.spawner.hidden).toBe(false);
    expect(result.spawner.icon).toEqual({ url: 'https://example.com/icon.png' });
    expect(result.spawner.logo).toEqual({ url: 'https://example.com/logo.png' });
  });

  it('should preserve podTemplate metadata from form data', () => {
    const formData = buildMockFormData();
    const original = buildMockApiUpdate();

    const result = convertFormDataToUpdate(formData, original);

    expect(result.podTemplate.podMetadata).toEqual({
      labels: { app: 'test' },
      annotations: { note: 'test-annotation' },
    });
    expect(result.podTemplate.volumeMountPaths).toEqual({ home: '/home/jovyan' });
  });

  it('should map image config values correctly', () => {
    const formData = buildMockFormData();
    const original = buildMockApiUpdate();

    const result = convertFormDataToUpdate(formData, original);
    const img = result.podTemplate.options.imageConfig.values[0];

    expect(img.id).toBe('img-1');
    expect(img.spawner.displayName).toBe('Image One');
    expect(img.spawner.description).toBe('First image');
    expect(img.spec.image).toBe('registry.io/img:v1');
    expect(img.spec.ports).toEqual([{ id: 'http', port: 8888, displayName: 'HTTP' }]);
  });

  it('should preserve all ports when an image has multiple ports', () => {
    const formData = buildMockFormData({
      imageConfig: {
        default: 'img-1',
        values: [
          {
            id: 'img-1',
            displayName: 'Image One',
            description: 'First image',
            hidden: false,
            labels: [],
            image: 'registry.io/img:v1',
            imagePullPolicy: ImagePullPolicy.IfNotPresent,
            ports: [
              { id: 'jupyter', displayName: 'JupyterLab', port: 8888, protocol: 'HTTP' as const },
              { id: 'mlflow', displayName: 'MLflow', port: 5000, protocol: 'HTTP' as const },
              {
                id: 'tensorboard',
                displayName: 'TensorBoard',
                port: 6006,
                protocol: 'HTTP' as const,
              },
            ],
            restrictions: { deny: false },
          },
        ],
      },
    });
    const original = buildMockApiUpdate();

    const result = convertFormDataToUpdate(formData, original);
    const [imgResult] = result.podTemplate.options.imageConfig.values;
    const { ports } = imgResult.spec;

    expect(ports).toHaveLength(3);
    expect(ports[0]).toEqual({ id: 'jupyter', displayName: 'JupyterLab', port: 8888 });
    expect(ports[1]).toEqual({ id: 'mlflow', displayName: 'MLflow', port: 5000 });
    expect(ports[2]).toEqual({ id: 'tensorboard', displayName: 'TensorBoard', port: 6006 });
  });

  it('should omit displayName from port payload when the form value is an empty string', () => {
    const formData = buildMockFormData({
      imageConfig: {
        default: 'img-1',
        values: [
          {
            id: 'img-1',
            displayName: 'Image One',
            description: 'First image',
            hidden: false,
            labels: [],
            image: 'registry.io/img:v1',
            imagePullPolicy: ImagePullPolicy.IfNotPresent,
            ports: [{ id: 'http', displayName: '', port: 8888, protocol: 'HTTP' as const }],
            restrictions: { deny: false },
          },
        ],
      },
    });
    const original = buildMockApiUpdate();

    const result = convertFormDataToUpdate(formData, original);
    const [imgResult] = result.podTemplate.options.imageConfig.values;

    expect(imgResult.spec.ports[0].displayName).toBeUndefined();
  });

  it('should map pod config values with resources correctly', () => {
    const formData = buildMockFormData();
    const original = buildMockApiUpdate();

    const result = convertFormDataToUpdate(formData, original);
    const pod = result.podTemplate.options.podConfig.values[0];

    expect(pod.id).toBe('pod-1');
    expect(pod.spawner.displayName).toBe('Pod One');
    expect(pod.spec.resources).toEqual({
      requests: { cpu: '1', memory: '2Gi' },
      limits: { cpu: '2', memory: '4Gi' },
    });
    expect(pod.spec.nodeSelector).toEqual({ 'kubernetes.io/os': 'linux' });
  });

  it('should preserve non-form top-level fields from original via spreading', () => {
    const original = buildMockApiUpdate();

    (original as unknown as Record<string, unknown>).futureApiField = {
      enabled: true,
      nested: {
        value: 'preserve-me',
      },
    };

    const formData = buildMockFormData();
    const result = convertFormDataToUpdate(formData, original);

    expect((result as unknown as Record<string, unknown>).futureApiField).toEqual({
      enabled: true,
      nested: {
        value: 'preserve-me',
      },
    });
  });

  it('should preserve non-form fields from original via spreading', () => {
    const original = buildMockApiUpdate();
    // Add a non-form field to a pod config spec
    (
      original.podTemplate.options.podConfig.values[0].spec as unknown as Record<string, unknown>
    ).affinity = {
      nodeAffinity: {
        requiredDuringSchedulingIgnoredDuringExecution: {
          nodeSelectorTerms: [
            {
              matchExpressions: [
                { key: 'gpu', operator: V1LabelSelectorOperator.LabelSelectorOpExists },
              ],
            },
          ],
        },
      },
    };

    const formData = buildMockFormData();
    const result = convertFormDataToUpdate(formData, original);

    // The affinity field should be preserved from the original via ...originalValue?.spec spread
    expect(
      (result.podTemplate.options.podConfig.values[0].spec as unknown as Record<string, unknown>)
        .affinity,
    ).toBeDefined();
  });

  it('should preserve non-form podTemplate fields from original via spreading', () => {
    const original = buildMockApiUpdate();
    // Add non-form podTemplate fields
    (original.podTemplate as unknown as Record<string, unknown>).extraEnv = [
      { name: 'MY_VAR', value: 'test' },
    ];

    const formData = buildMockFormData();
    const result = convertFormDataToUpdate(formData, original);

    // extraEnv should be preserved via ...original.podTemplate spread
    expect((result.podTemplate as unknown as Record<string, unknown>).extraEnv).toEqual([
      { name: 'MY_VAR', value: 'test' },
    ]);
    expect(result.podTemplate.serviceAccount).toEqual(original.podTemplate.serviceAccount);
  });

  it('should preserve culling config from form data', () => {
    const formData = buildMockFormData();
    const original = buildMockApiUpdate();

    const result = convertFormDataToUpdate(formData, original);

    expect(result.podTemplate.activityProbe).toEqual({
      probeIntervalSeconds: 3600,
      podExec: { script: '#!/usr/bin/env bash\nexit 0' },
    });
  });

  it('should convert empty string optional fields to undefined', () => {
    const formData = buildMockFormData();
    formData.properties.deprecationMessage = '';
    formData.properties.icon = { url: '' };
    formData.properties.logo = { url: '' };

    const original = buildMockApiUpdate();
    const result = convertFormDataToUpdate(formData, original);

    expect(result.spawner.deprecationMessage).toBeUndefined();
    expect(result.spawner.icon).toEqual({ url: undefined });
    expect(result.spawner.logo).toEqual({ url: undefined });
  });

  it('should use configMap-based icon when configMap is set', () => {
    const formData = buildMockFormData({
      properties: {
        displayName: 'Test WK',
        description: 'A test workspace kind',
        deprecated: false,
        deprecationMessage: '',
        hidden: false,
        icon: {
          configMap: {
            name: 'my-icons',
            namespace: 'default',
            key: 'icon.svg',
            mediaType: V1Beta1WorkspaceKindAssetMediaType.WorkspaceKindAssetMediaTypeSVG,
          },
        },
        logo: { url: 'https://example.com/logo.png' },
      },
    });
    const original = buildMockApiUpdate();
    const result = convertFormDataToUpdate(formData, original);

    expect(result.spawner.icon).toEqual({
      configMap: {
        name: 'my-icons',
        namespace: 'default',
        key: 'icon.svg',
        mediaType: V1Beta1WorkspaceKindAssetMediaType.WorkspaceKindAssetMediaTypeSVG,
      },
    });
    expect(result.spawner.logo).toEqual({ url: 'https://example.com/logo.png' });
  });

  it('should use configMap-based logo when configMap is set', () => {
    const formData = buildMockFormData({
      properties: {
        displayName: 'Test WK',
        description: 'A test workspace kind',
        deprecated: false,
        deprecationMessage: '',
        hidden: false,
        icon: { url: 'https://example.com/icon.png' },
        logo: {
          configMap: {
            name: 'my-logos',
            namespace: 'kubeflow',
            key: 'logo.svg',
            mediaType: V1Beta1WorkspaceKindAssetMediaType.WorkspaceKindAssetMediaTypeSVG,
          },
        },
      },
    });
    const original = buildMockApiUpdate();
    const result = convertFormDataToUpdate(formData, original);

    expect(result.spawner.icon).toEqual({ url: 'https://example.com/icon.png' });
    expect(result.spawner.logo).toEqual({
      configMap: {
        name: 'my-logos',
        namespace: 'kubeflow',
        key: 'logo.svg',
        mediaType: V1Beta1WorkspaceKindAssetMediaType.WorkspaceKindAssetMediaTypeSVG,
      },
    });
  });

  it('should preserve the original volumeMountPaths.home (immutable field)', () => {
    const formData = buildMockFormData({
      podTemplate: {
        podMetadata: { labels: {}, annotations: {} },
        volumeMountPaths: { home: '/home/changed-by-user' },
      },
    });
    const original = buildMockApiUpdate();
    const result = convertFormDataToUpdate(formData, original);

    expect(result.podTemplate.volumeMountPaths).toEqual({ home: '/home/jovyan' });
  });

  it('should convert podConfig redirect to API format when present', () => {
    const formData = buildMockFormData();
    formData.podConfig.values![0].redirect = {
      to: 'pod-2',
      message: {
        level: OptionsRedirectMessageLevel.RedirectMessageLevelInfo,
        text: 'Upgraded to pod-2',
      },
    };
    const original = buildMockApiUpdate();
    const result = convertFormDataToUpdate(formData, original);

    expect(result.podTemplate.options.podConfig.values[0].redirect).toEqual({
      to: 'pod-2',
      message: {
        level: 'Info',
        text: 'Upgraded to pod-2',
      },
    });
  });

  it('should omit podConfig redirect when to is empty or undefined', () => {
    const formData = buildMockFormData();
    formData.podConfig.values![0].redirect = {
      to: '',
    };
    const original = buildMockApiUpdate();
    const result = convertFormDataToUpdate(formData, original);

    expect(result.podTemplate.options.podConfig.values[0].redirect).toBeUndefined();
  });

  it('should omit redirect message when text is empty or whitespace-only', () => {
    const formData = buildMockFormData();
    formData.podConfig.values![0].redirect = {
      to: 'pod-2',
      message: {
        level: OptionsRedirectMessageLevel.RedirectMessageLevelInfo,
        text: '   ',
      },
    };
    const original = buildMockApiUpdate();
    const result = convertFormDataToUpdate(formData, original);

    expect(result.podTemplate.options.podConfig.values[0].redirect).toEqual({
      to: 'pod-2',
    });
  });

  it('should preserve podConfig redirect with message through Form -> YAML -> Form round trip', () => {
    const formData = buildMockFormData();
    formData.podConfig.values![0].redirect = {
      to: 'pod-2',
      message: {
        level: OptionsRedirectMessageLevel.RedirectMessageLevelWarning,
        text: 'Deprecation notice: use pod-2 instead',
      },
    };
    const original = buildMockApiUpdate();

    // Form -> YAML
    const updateObj = convertFormDataToUpdate(formData, original);
    const yamlStr = yaml.dump(updateObj, { noRefs: true });

    // YAML -> Form
    const parsed = yaml.load(yamlStr) as WorkspacekindsWorkspaceKindUpdate;
    const roundTrippedFormData = convertToFormData(parsed);

    expect(roundTrippedFormData.podConfig.values![0].redirect).toEqual({
      to: 'pod-2',
      message: {
        level: 'Warning',
        text: 'Deprecation notice: use pod-2 instead',
      },
    });
  });

  it('should preserve podConfig target-only redirect through Form -> YAML -> Form round trip', () => {
    const formData = buildMockFormData();
    formData.podConfig.values![0].redirect = {
      to: 'pod-2',
    };
    const original = buildMockApiUpdate();

    // Form -> YAML
    const updateObj = convertFormDataToUpdate(formData, original);
    const yamlStr = yaml.dump(updateObj, { noRefs: true });

    // YAML -> Form
    const parsed = yaml.load(yamlStr) as WorkspacekindsWorkspaceKindUpdate;
    const roundTrippedFormData = convertToFormData(parsed);

    expect(roundTrippedFormData.podConfig.values![0].redirect).toEqual({
      to: 'pod-2',
      message: undefined,
    });
  });

  it('should preserve podConfig redirect on initial load and reopen workflow', () => {
    const apiUpdate = buildMockApiUpdate();
    apiUpdate.podTemplate.options.podConfig.values[0].redirect = {
      to: 'pod-2',
      message: {
        level: V1Beta1RedirectMessageLevel.RedirectMessageLevelInfo,
        text: 'Redirected to pod-2',
      },
    };

    const formData = convertToFormData(apiUpdate);

    expect(formData.podConfig.values![0].redirect).toEqual({
      to: 'pod-2',
      message: {
        level: 'Info',
        text: 'Redirected to pod-2',
      },
    });
  });

  it('should preserve untouched image redirect message text without trimming', () => {
    const formData = buildMockFormData();
    formData.imageConfig.values![0].redirect = {
      to: 'img-2',
      message: {
        level: OptionsRedirectMessageLevel.RedirectMessageLevelInfo,
        text: ' x',
      },
    };
    const original = buildMockApiUpdate();
    const result = convertFormDataToUpdate(formData, original);

    expect(result.podTemplate.options.imageConfig.values[0].redirect).toEqual({
      to: 'img-2',
      message: {
        level: 'Info',
        text: ' x',
      },
    });
  });

  it('should preserve untouched image redirect message with leading whitespace through Form -> YAML -> Form round trip', () => {
    const formData = buildMockFormData();
    formData.imageConfig.values![0].redirect = {
      to: 'img-2',
      message: {
        level: OptionsRedirectMessageLevel.RedirectMessageLevelInfo,
        text: ' x',
      },
    };
    const original = buildMockApiUpdate();

    // Form -> YAML
    const updateObj = convertFormDataToUpdate(formData, original);
    const yamlStr = yaml.dump(updateObj, { noRefs: true });

    // YAML -> Form
    const parsed = yaml.load(yamlStr) as WorkspacekindsWorkspaceKindUpdate;
    const roundTrippedFormData = convertToFormData(parsed);

    expect(roundTrippedFormData.imageConfig.values![0].redirect).toEqual({
      to: 'img-2',
      message: {
        level: 'Info',
        text: ' x',
      },
    });
  });

  it('should preserve podConfig redirect message text with leading whitespace without trimming', () => {
    const formData = buildMockFormData();
    formData.podConfig.values![0].redirect = {
      to: 'pod-2',
      message: {
        level: OptionsRedirectMessageLevel.RedirectMessageLevelInfo,
        text: ' x',
      },
    };
    const original = buildMockApiUpdate();
    const result = convertFormDataToUpdate(formData, original);

    expect(result.podTemplate.options.podConfig.values[0].redirect).toEqual({
      to: 'pod-2',
      message: {
        level: 'Info',
        text: ' x',
      },
    });
  });

  it('should format seconds below 60 as whole seconds', () => {
    expect(formatSeconds(0)).toBe('0 seconds');
    expect(formatSeconds(1)).toBe('1 second');
    expect(formatSeconds(15)).toBe('15 seconds');
    expect(formatSeconds(59)).toBe('59 seconds');
  });

  it('should format exact minutes', () => {
    expect(formatSeconds(60)).toBe('1 minute');
    expect(formatSeconds(120)).toBe('2 minutes');
    expect(formatSeconds(300)).toBe('5 minutes');
  });

  it('should format exact hours', () => {
    expect(formatSeconds(3600)).toBe('1 hour');
    expect(formatSeconds(7200)).toBe('2 hours');
    expect(formatSeconds(10800)).toBe('3 hours');
  });

  it('should format exact days', () => {
    expect(formatSeconds(86400)).toBe('1 day');
    expect(formatSeconds(172800)).toBe('2 days');
  });

  it('should round non-round values to nearest 0.25', () => {
    expect(formatSeconds(5400)).toBe('1.5 hours');
    expect(formatSeconds(2700)).toBe('45 minutes');
    expect(formatSeconds(4500)).toBe('1.25 hours');
    expect(formatSeconds(90)).toBe('1.5 minutes');
    expect(formatSeconds(129600)).toBe('1.5 days');
  });

  it('should round ugly decimals cleanly', () => {
    expect(formatSeconds(3661)).toBe('1 hour');
    expect(formatSeconds(3700)).toBe('1 hour');
    expect(formatSeconds(4000)).toBe('1 hour');
    expect(formatSeconds(86500)).toBe('1 day');
  });

  it('should use correct singular/plural', () => {
    expect(formatSeconds(60)).toBe('1 minute');
    expect(formatSeconds(120)).toBe('2 minutes');
    expect(formatSeconds(3600)).toBe('1 hour');
    expect(formatSeconds(7200)).toBe('2 hours');
    expect(formatSeconds(86400)).toBe('1 day');
    expect(formatSeconds(172800)).toBe('2 days');
  });
  it('should convert activityRules from form data, stripping the id field', () => {
    const formData = buildMockFormData({
      activityRules: [
        {
          id: 'rule-1',
          config: { secondsSinceActive: 3600, minRunningSeconds: 300 },
          match: [
            {
              matchNamespace: {
                selector: { matchLabels: { tier: 'development' } },
              },
            },
          ],
          effect: { pauseWorkspace: true },
        },
        {
          id: 'rule-2',
          config: { secondsSinceActive: 86400 },
          effect: { pauseWorkspace: true },
        },
      ],
    });
    const original = buildMockApiUpdate();
    const result = convertFormDataToUpdate(formData, original);

    expect(result.activityRules).toHaveLength(2);
    expect(result.activityRules![0]).toEqual({
      config: { secondsSinceActive: 3600, minRunningSeconds: 300 },
      match: [
        {
          matchNamespace: {
            selector: { matchLabels: { tier: 'development' } },
          },
        },
      ],
      effect: { pauseWorkspace: true },
    });
    expect(result.activityRules![1]).toEqual({
      config: { secondsSinceActive: 86400 },
      effect: { pauseWorkspace: true },
    });
  });

  it('should output undefined activityRules when form data has no rules', () => {
    const formData = buildMockFormData();
    const original = buildMockApiUpdate();
    const result = convertFormDataToUpdate(formData, original);

    expect(result.activityRules).toBeUndefined();
  });

  it('should output empty activityRules array when form data has empty array', () => {
    const formData = buildMockFormData({ activityRules: [] });
    const original = buildMockApiUpdate();
    const result = convertFormDataToUpdate(formData, original);

    expect(result.activityRules).toEqual([]);
  });

  it('should preserve filterRules from the original update', () => {
    const original = buildMockApiUpdate({
      filterRules: [
        {
          scope: V1Beta1FilterRuleScope.FilterRuleScopeWorkspaceKind,
          effect: {
            ui: {
              hide: true,
            },
          },
          match: [
            {
              matchNamespace: {
                selector: {
                  matchLabels: {
                    team: 'team_1',
                  },
                },
              },
            },
          ],
        },
      ],
    });

    const formData = buildMockFormData();
    const result = convertFormDataToUpdate(formData, original);

    expect(result.filterRules).toEqual(original.filterRules);
  });
});

describe('getActivityRuleMatchLabels', () => {
  it('should return undefined for an omitted match list', () => {
    expect(getActivityRuleMatchLabels(undefined, 'matchNamespace')).toBeUndefined();
  });

  it('should return only the labels of the requested matcher', () => {
    const match: WorkspacekindsActivityRuleMatch[] = [
      { matchNamespace: { selector: { matchLabels: { tier: 'development' } } } },
      { matchPodConfig: { selector: { matchLabels: { cpu: '100m' } } } },
    ];
    expect(getActivityRuleMatchLabels(match, 'matchNamespace')).toEqual({ tier: 'development' });
    expect(getActivityRuleMatchLabels(match, 'matchPodConfig')).toEqual({ cpu: '100m' });
  });

  it('should merge labels across multiple conditions using the same matcher', () => {
    const match: WorkspacekindsActivityRuleMatch[] = [
      { matchNamespace: { selector: { matchLabels: { tier: 'development' } } } },
      { matchNamespace: { selector: { matchLabels: { team: 'ml' } } } },
    ];
    expect(getActivityRuleMatchLabels(match, 'matchNamespace')).toEqual({
      tier: 'development',
      team: 'ml',
    });
  });

  it('should return undefined when the matcher only uses matchExpressions', () => {
    const match: WorkspacekindsActivityRuleMatch[] = [
      {
        matchPodConfig: {
          selector: {
            matchExpressions: [
              { key: 'cpu', operator: V1LabelSelectorOperator.LabelSelectorOpExists },
            ],
          },
        },
      },
    ];
    expect(getActivityRuleMatchLabels(match, 'matchPodConfig')).toBeUndefined();
  });
});

describe('buildActivityRuleMatch', () => {
  it('should return undefined when no labels are given', () => {
    expect(buildActivityRuleMatch({})).toBeUndefined();
    expect(buildActivityRuleMatch({ namespaceLabels: {}, podConfigLabels: {} })).toBeUndefined();
  });

  it('should build one condition per matcher with labels', () => {
    expect(
      buildActivityRuleMatch({
        namespaceLabels: { tier: 'development' },
        podConfigLabels: { cpu: '100m' },
      }),
    ).toEqual([
      { matchNamespace: { selector: { matchLabels: { tier: 'development' } } } },
      { matchPodConfig: { selector: { matchLabels: { cpu: '100m' } } } },
    ]);
  });

  it('should omit the condition for a matcher without labels', () => {
    expect(buildActivityRuleMatch({ podConfigLabels: { cpu: '100m' } })).toEqual([
      { matchPodConfig: { selector: { matchLabels: { cpu: '100m' } } } },
    ]);
  });
});

describe('getRedirectMessageError', () => {
  it('returns undefined when redirect is missing or has no target', () => {
    expect(getRedirectMessageError(undefined)).toBeUndefined();
    expect(getRedirectMessageError({ to: '' })).toBeUndefined();
  });

  it('returns undefined when message text is missing or whitespace-only', () => {
    expect(getRedirectMessageError({ to: 'pod-2' })).toBeUndefined();
    expect(
      getRedirectMessageError({
        to: 'pod-2',
        message: { level: OptionsRedirectMessageLevel.RedirectMessageLevelInfo, text: '' },
      }),
    ).toBeUndefined();
    expect(
      getRedirectMessageError({
        to: 'pod-2',
        message: { level: OptionsRedirectMessageLevel.RedirectMessageLevelInfo, text: '    ' },
      }),
    ).toBeUndefined();
  });

  it('returns undefined for a valid message', () => {
    expect(
      getRedirectMessageError({
        to: 'pod-2',
        message: {
          level: OptionsRedirectMessageLevel.RedirectMessageLevelInfo,
          text: 'Valid message',
        },
      }),
    ).toBeUndefined();
  });

  it('counts runes on raw un-trimmed text, allowing " x" as 2 characters', () => {
    expect(
      getRedirectMessageError({
        to: 'pod-2',
        message: { level: OptionsRedirectMessageLevel.RedirectMessageLevelInfo, text: ' x' },
      }),
    ).toBeUndefined();
  });

  it('rejects message with less than 2 runes', () => {
    expect(
      getRedirectMessageError({
        to: 'pod-2',
        message: { level: OptionsRedirectMessageLevel.RedirectMessageLevelInfo, text: 'a' },
      }),
    ).toBe('Message text must be at least 2 characters.');

    // Astral-plane Unicode character (1 rune, though UTF-16 length is 2)
    expect(
      getRedirectMessageError({
        to: 'pod-2',
        message: { level: OptionsRedirectMessageLevel.RedirectMessageLevelInfo, text: '\u{20000}' },
      }),
    ).toBe('Message text must be at least 2 characters.');
  });

  it('accepts multi-byte Unicode letters when rune count >= 2', () => {
    // 2 astral-plane Unicode letters (2 runes, though UTF-16 length is 4)
    expect(
      getRedirectMessageError({
        to: 'pod-2',
        message: {
          level: OptionsRedirectMessageLevel.RedirectMessageLevelInfo,
          text: '\u{20000}\u{20001}',
        },
      }),
    ).toBeUndefined();
  });

  it('accepts 600 supplementary-plane Unicode letters (rune count 600, UTF-16 length 1200)', () => {
    const astral600 = '\u{20000}'.repeat(600);
    expect(
      getRedirectMessageError({
        to: 'pod-2',
        message: { level: OptionsRedirectMessageLevel.RedirectMessageLevelInfo, text: astral600 },
      }),
    ).toBeUndefined();
  });

  it('rejects characters not matching the allowlist regex', () => {
    expect(
      getRedirectMessageError({
        to: 'pod-2',
        message: {
          level: OptionsRedirectMessageLevel.RedirectMessageLevelInfo,
          text: 'hello \u{1F9AD}',
        }, // emoji 🦭
      }),
    ).toBe(REDIRECT_MESSAGE_ALLOWED_CHARS_MESSAGE);

    expect(
      getRedirectMessageError({
        to: 'pod-2',
        message: {
          level: OptionsRedirectMessageLevel.RedirectMessageLevelInfo,
          text: 'price $100',
        },
      }),
    ).toBe(REDIRECT_MESSAGE_ALLOWED_CHARS_MESSAGE);

    expect(
      getRedirectMessageError({
        to: 'pod-2',
        message: {
          level: OptionsRedirectMessageLevel.RedirectMessageLevelInfo,
          text: '<script>alert(1)</script>',
        },
      }),
    ).toBe(REDIRECT_MESSAGE_ALLOWED_CHARS_MESSAGE);
  });

  it('enforces maxLength of 1024 runes', () => {
    const valid1024 = 'a'.repeat(1024);
    expect(
      getRedirectMessageError({
        to: 'pod-2',
        message: { level: OptionsRedirectMessageLevel.RedirectMessageLevelInfo, text: valid1024 },
      }),
    ).toBeUndefined();

    const invalid1025 = 'a'.repeat(1025);
    expect(
      getRedirectMessageError({
        to: 'pod-2',
        message: { level: OptionsRedirectMessageLevel.RedirectMessageLevelInfo, text: invalid1025 },
      }),
    ).toBe('Message text cannot exceed 1024 characters.');
  });
});

describe('normalizeRedirect', () => {
  it('returns undefined when redirect is missing or has an empty target', () => {
    expect(normalizeRedirect(undefined)).toBeUndefined();
    expect(normalizeRedirect({ to: '' })).toBeUndefined();
  });

  it('omits message property entirely when message is missing or whitespace-only', () => {
    expect(normalizeRedirect({ to: 'pod-2' })).toEqual({ to: 'pod-2' });
    expect(
      normalizeRedirect({
        to: 'pod-2',
        message: { level: OptionsRedirectMessageLevel.RedirectMessageLevelInfo, text: '' },
      }),
    ).toEqual({ to: 'pod-2' });
    expect(
      normalizeRedirect({
        to: 'pod-2',
        message: { level: OptionsRedirectMessageLevel.RedirectMessageLevelWarning, text: '   ' },
      }),
    ).toEqual({ to: 'pod-2' });
  });

  it('defaults level to Info when level is omitted', () => {
    expect(
      normalizeRedirect({
        to: 'pod-2',
        message: { text: 'Valid message' } as unknown as OptionsOptionRedirect['message'],
      }),
    ).toEqual({
      to: 'pod-2',
      message: {
        level: OptionsRedirectMessageLevel.RedirectMessageLevelInfo,
        text: 'Valid message',
      },
    });
  });

  it('preserves existing level and verbatim text without trimming', () => {
    expect(
      normalizeRedirect({
        to: 'pod-2',
        message: {
          level: OptionsRedirectMessageLevel.RedirectMessageLevelWarning,
          text: ' x',
        },
      }),
    ).toEqual({
      to: 'pod-2',
      message: {
        level: OptionsRedirectMessageLevel.RedirectMessageLevelWarning,
        text: ' x',
      },
    });
  });
});

describe('validatePort', () => {
  const declared: V1Beta1WorkspaceKindPort[] = ['http', 'jupyter'].map((id) => ({
    id,
    defaultDisplayName: id,
    protocol: V1Beta1ImagePortProtocol.ImagePortProtocolHTTP,
  }));
  const port = (overrides: Partial<WorkspaceKindImagePort> = {}): WorkspaceKindImagePort => ({
    id: 'http',
    displayName: '',
    port: 8888,
    protocol: 'HTTP',
    ...overrides,
  });
  const validate = (p: WorkspaceKindImagePort, others: WorkspaceKindImagePort[] = []) =>
    validatePort(p, 0, [p, ...others], declared);

  const RANGE = 'Port must be between 1 and 65535';
  it.each([
    [1, undefined],
    [65535, undefined],
    [0, RANGE],
    [-1, RANGE],
    [65536, RANGE],
    [8888.5, RANGE],
  ])('port %p -> %p', (value, expected) => {
    expect(validate(port({ port: value })).port).toBe(expected);
  });

  const MIN = 'Display name must be at least 2 characters';
  const MAX = 'Display name cannot exceed 64 characters';
  // Lengths are Unicode code points (CRD MinLength/MaxLength), not UTF-16 units.
  it.each([
    ['empty (optional)', '', undefined],
    ['1 char', 'X', MIN],
    ['2 chars', 'JL', undefined],
    ['1 astral code point', '😀', MIN],
    ['2 astral code points', '😀😀', undefined],
    ['64 chars', 'a'.repeat(64), undefined],
    ['65 chars', 'a'.repeat(65), MAX],
    ['64 astral code points', '😀'.repeat(64), undefined],
    ['65 astral code points', '😀'.repeat(65), MAX],
  ])('display name %s', (_, displayName, expected) => {
    expect(validate(port({ displayName })).displayName).toBe(expected);
  });

  it.each([
    ['a declared ID', port(), [], declared, undefined],
    ['an empty ID', port({ id: '' }), [], declared, 'Port ID is required'],
    ['an undeclared ID', port({ id: 'legacy' }), [], declared, 'ID must reference a declared port'],
    ['an ID used by another row', port(), [port({ port: 8889 })], declared, 'ID must be unique'],
    ['any ID when none are declared', port(), [], [], 'No ports are declared in the pod template'],
  ])('id: %s', (_, p, others, declaredPorts, expected) => {
    expect(validatePort(p, 0, [p, ...others], declaredPorts).id).toBe(expected);
  });

  it('rejects a port number used by another row', () => {
    expect(validate(port(), [port({ id: 'jupyter' })]).port).toBe('Port number is already in use');
  });
});
