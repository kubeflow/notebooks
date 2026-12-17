# Development Guide - Kubeflow Notebooks v2

Thanks for your interest in developing Kubeflow Notebooks v2! 

This document provides instructions to help you set up your development environment and get started with contributing to the project.

Please refer to the [`CONTRIBUTING.md`](../CONTRIBUTING.md) for general guidelines on contributing to the project.

## Project Structure

Kubeflow Notebooks v2 is organized into several key components:

- [`workspaces/controller`](../workspaces/controller): A Kubernetes controller and webook written in Go.
- [`workspaces/backend`](../workspaces/backend): A backend API server written in Go _(note: also uses controller-runtime)_
- [`workspaces/frontend`](../workspaces/frontend): A React-based frontend application.

## Development Workflow

### STEP 1 - Find areas to contribute

- Check the [issue tracker](https://github.com/kubeflow/notebooks/issues?q=is%3Aissue%20state%3Aopen%20label%3Aarea%2Fv2) for open issues
   - __NOTE:__ please make a comment if you intend to work on an issue to avoid duplication of effort.
- Introduce yourself on [`#kubeflow-notebooks` channel](https://www.kubeflow.org/docs/about/community/#kubeflow-slack-channels) and share your background/interests
- Attend the [Kubeflow Notebooks WG Calls](https://www.kubeflow.org/docs/about/community/#kubeflow-community-meetings) and ask for guidance

### STEP 2 - Make code changes

- Keep changes focused and small
- This guide covers two common approaches to set up your development environment:
   - [Developing with Tilt (Recommended)](#developing-with-tilt-recommended)
   - [Developing Locally](#developing-locally)
- Ensure you add appropriate tests (unit and e2e) for new features or bug fixes
- You may want to use interactive tools like [`k9s`](https://k9scli.io/) to help inspect your Kubernetes cluster during development

### STEP 3 - Run tests and linting

- Overall e2e Tests:
   - __TBA:__ instructions for running e2e tests will be added here once available.
- Controller:
   - Unit Tests: `make test`
   - Integration Tests: `make test-e2e`
   - Linting: `make lint`
- Backend:
   - Unit Tests: `make test`
   - Linting: `make lint`
- Frontend:
   - Unit Tests + Linting: `npm run test`

### STEP 4 - Submit a pull request

- Follow the [contributing guidelines](../CONTRIBUTING.md)
- Remember to raise your PR against the `notebooks-v2` branch
- Ensure your PR includes:
  - A clear description of the changes
  - Relevant issue references
  - Tests for new features or bug fixes
  - Passing tests and linting checks
- Git Tips:
   - If you are brand new to git, see GitHub's [Git Guide](https://github.com/git-guides)
   - For more advanced git usage, see the [Git Book](https://git-scm.com/book/en/v2)
   - Unless you are confident it's not appropriate, please [__SQUASH__ your commits](https://git-scm.com/book/en/v2/Git-Tools-Rewriting-History) to a __single commit__ before requesting a PR review.
      - `git rebase -i HEAD~n` where `n` is the number of commits to squash.
      - Mark all but the first commit as `squash` or `s`.
      - Edit the commit message as needed.

## Developing with Tilt (recommended)

[Tilt](https://github.com/tilt-dev/tilt) makes it much easier to develop Kubernetes controllers (especially with webhooks) locally by providing a live-reload development environment.

### Tilt - Prerequisites

Before using Tilt, ensure you have the following installed:

- [Tilt](https://docs.tilt.dev/install.html) - v0.33.0 or later
- [Docker](https://docs.docker.com/get-docker/) - for building and running containers
- [Kubernetes cluster](https://kubernetes.io/docs/setup/) - a local cluster (e.g., [Kind](https://kind.sigs.k8s.io/))
- [kubectl](https://kubernetes.io/docs/tasks/tools/) - configured to connect to your cluster

### Tilt - System Requirements

The Tilt development environment runs a 2-node Kind cluster with Istio, cert-manager, and the full Kubeflow Notebooks stack. Ensure your machine meets these minimums:

| | Minimum | Recommended |
|---|---------|-------------|
| **CPU** | 4 cores | 8 cores |
| **Memory** | 6 GB (allocated to Docker/Podman) | 8 GB |
| **Disk** | 5 GB free (images + cluster state) | 10 GB free |

> [!NOTE]
>
> The frontend webpack dev server is the heaviest component, requesting 3 GiB of memory.
> If resources are tight, you can run without it using `ENABLE_FRONTEND=false ENABLE_DASHBOARD=false make tilt-up`,
> which reduces memory requirements by roughly 3 GiB.

### Tilt - Quick Start

First, verify that you have the required tools installed and check their versions:

```bash
tilt version
docker --version
kubectl version --client
```

You can now start developing with Tilt by following these steps:

```bash
# (from the root of the repository)
cd developing

# OPTION 1: run with the frontend enabled (default)
make tilt-up

# OPTION 2: run with prometheus metrics enabled
ENABLE_PROMETHEUS=true make tilt-up

# OPTION 3: run with metrics-server enabled (kubectl top verification)
ENABLE_METRICS_SERVER=true make tilt-up

# OPTION 4: run with a local image registry enabled (faster incremental rebuilds)
ENABLE_REGISTRY=true make tilt-up

# OPTION 5: run with simulated GPUs enabled (schedule GPU workspaces without hardware)
ENABLE_FAKE_GPU=true make tilt-up
```

What this does:

- Set up the Kind cluster (if it doesn't exist)
- Install cert-manager
- Install Istio service mesh and configure the ingress gateway
- Open the Tilt UI in your browser (usually http://localhost:10350)
- Build and deploy the controller, backend, and frontend (if enabled) to your Kubernetes cluster
- Set up port forwarding through the Istio ingress gateway for production-like routing
- Enable live updates when you make code changes

> [!IMPORTANT]
> 
> Always use `make tilt-up` instead of running `tilt up` directly. 
> 
> The Makefile ensures:
> - The Kind cluster exists and is properly configured
> - The Kubernetes context is switched to `kind-tilt`
> - Cert-manager is installed (required for webhooks)
> - Istio is installed and the ingress gateway is ready
> - All prerequisites are met before Tilt starts

> [!TIP]
>
> To run Tilt without the frontend (useful for backend/controller-only development):
>
> ```bash
> ENABLE_FRONTEND=false ENABLE_DASHBOARD=false make tilt-up
> ```

> [!TIP]
>
> `ENABLE_METRICS_SERVER=true` installs [metrics-server](https://github.com/kubernetes-sigs/metrics-server), registering the `metrics.k8s.io` API so `kubectl top nodes` / `kubectl top pods` work against the cluster.

> [!TIP]
>
> `ENABLE_REGISTRY=true` creates the Kind cluster via [ctlptl](https://github.com/tilt-dev/ctlptl) with a local container registry, so Tilt pushes images to it instead of loading them into the Kind nodes, speeding up incremental rebuilds. A pinned `ctlptl` is installed into `developing/bin` automatically (via `go install`).
>
> The `kubeflow-registry` container (and its cached image layers) outlives the cluster, so it is reused if the cluster is deleted or recreated. Enabling it on an existing `tilt` cluster that was created without the registry recreates the cluster. Disabling it afterwards does not remove the registry wiring, so Tilt keeps pushing to the registry until the cluster is recreated.
>
> The registry listens on `localhost:5001` (override with `REGISTRY_PORT`; changing it recreates the registry). With `KIND_EXPERIMENTAL_PROVIDER=podman`, Podman must also be configured to allow plain-HTTP pushes to that address. `make tilt-up` checks for this and, if it's missing, prints the one-time command to add the required `registries.conf` entry.
>
> `ctlptl` sends anonymized usage statistics by default; opt out with `./bin/ctlptl-* analytics opt out`.

> [!TIP]
>
> To persist these options instead of typing them on every invocation, copy [`tilt-config.mk.example`](./tilt-config.mk.example) to `tilt-config.mk` (gitignored) and uncomment the options you need:
>
> ```bash
> cp tilt-config.mk.example tilt-config.mk
> ```
>
> Options set on the command line (`make tilt-up VAR=x`) or in the environment (`VAR=x make tilt-up`) still take precedence over `tilt-config.mk`, as long as it uses `?=` assignments like the example.
> Run `make show-config` to print the effective value of each option and where it came from.

Wait until all resources show green/healthy status. 
The frontend may take a couple of minutes on first start as webpack compiles the bundle.

Access the components through the Istio ingress gateway:

- Frontend UI: `https://localhost:8443/workspaces/` (if enabled)
- Backend API: [Swagger UI](https://localhost:8443/workspaces/api/v1/swagger/index.html)
- Controller health: `http://localhost:8080/healthz` (bypasses Istio)

> [!NOTE]
>
> The Istio ingress gateway uses a self-signed TLS certificate.
> Your browser will show a certificate warning on first access — you can safely accept it for local development.

> [!NOTE]
>
> The frontend uses webpack's file watching for live updates, but hot module replacement (HMR) over WebSocket is not available through the Istio gateway.
> After making frontend changes, manually refresh your browser to see the updates.

You can now make changes to the codebase, and Tilt will automatically rebuild and redeploy the affected components.

### Tilt - Authentication & RBAC

The backend authenticates requests via `kubeflow-userid` and `kubeflow-groups` headers, then authorizes each API call with a Kubernetes [SubjectAccessReview](https://kubernetes.io/docs/reference/access-authn-authz/authorization/#checking-api-access).

Tilt deploys RBAC bindings for two development users which you can use while testing:

| User Name | Namespace Scope                                              | Description                         |
|-----------|--------------------------------------------------------------|-------------------------------------|
| `admin`   | Cluster-wide                                                 | Typical cluster admin permissions   |
| `user`    | `example-profile-1` (`default` if the dashboard is disabled) | Typical workspaces user permissions |

The bindings come from one of two kustomize targets, depending on if the Kubeflow Dashboard is enabled:

| Dashboard                | Manifests                                                                       | `user` is scoped to               |
|--------------------------|---------------------------------------------------------------------------------|-----------------------------------|
| `ENABLE_DASHBOARD=false` | [`./manifests/dev-resources-standalone/`](./manifests/dev-resources-standalone) | the `default` namespace           |
| `ENABLE_DASHBOARD=true`  | [`./manifests/dev-resources-dashboard/`](./manifests/dev-resources-dashboard)   | the `example-profile-1` namespace |

When the dashboard is enabled, `user` is scoped to a single profile namespace so it behaves like a real Kubeflow user who owns one profile.
These bindings use the same `kubeflow-workspaces-*` ClusterRoles that are defined by [`user_cluster_roles.yaml` in the controller manifests](../workspaces/controller/manifests/kustomize/base/manager/user_cluster_roles.yaml), so they reflect realistic Kubeflow RBAC behavior.

When the dashboard is enabled, profiles are created from those defined in [`./manifests/profiles/`](./manifests/profiles).

> [!TIP]
>
> You can switch between users from the **Debug** page in the frontend UI.
>
> * The default user is `admin`. 
> * Switch to `user` to test non-admin behavior (e.g., namespace-scoped permissions, 403 responses on admin-only pages).

To inspect the effective permissions for each dev user:

```bash
# admin (cluster-wide)
kubectl auth can-i --list --as=admin | grep -E '^Resources|^\S'

# user (namespace-scoped)
USER_NAME="user"
USER_NAMESPACE="example-profile-1" # or "default" if the dashboard is disabled
kubectl auth can-i --list --as="$USER_NAME" -n "$USER_NAMESPACE" | grep -E '^Resources|^\S'
```

### Tilt - Access Logging

Istio access logging is enabled on the ingress gateway, producing structured JSON logs that include authentication headers.
This is useful for verifying that `kubeflow-userid` and `kubeflow-groups` headers flow correctly from the frontend through Istio to the backend.

To tail the access logs:

```bash
kubectl logs -n istio-system -l app=istio-ingressgateway -f
```

Example log entry:

```json
{
    "duration": 105,
    "kubeflow_groups": null,
    "kubeflow_userid": "admin",
    "method": "GET",
    "path": "/workspaces/api/v1/workspaces/default",
    "response_code": 200,
    "timestamp": "2026-05-21T14:12:11.965Z",
    "upstream": "10.244.1.9:4000"
}
```

### Tilt - Simulating GPUs

The sample WorkspaceKinds ship a `big_gpu` podConfig that requests `nvidia.com/gpu: 1`, but the local Kind cluster advertises no GPU capacity, so GPU workspaces stay `Pending` forever. Setting `ENABLE_FAKE_GPU=true` installs the [fake-gpu-operator](https://github.com/run-ai/fake-gpu-operator) (FGO), which simulates GPUs at the Kubernetes API level — no driver and no hardware:

```bash
cd developing
ENABLE_FAKE_GPU=true make tilt-up
```

This labels the worker node, installs FGO (via Helm) into the `gpu-operator` namespace, and makes the worker advertise 8 simulated GPUs (FGO's built-in DGX A100 profile), so several GPU workspaces can run at once. A pinned `helm` is downloaded into `developing/bin/` automatically, so no separate installation is needed.

The GPU workspace options are already defined on the sample WorkspaceKinds, which Tilt does not apply automatically. Apply them, then create a GPU workspace (`spec.podTemplate.options.podConfig: big_gpu`) via the UI spawner or `kubectl`:

```bash
# (from the root of the repository)
kubectl apply -k workspaces/controller/manifests/kustomize/samples
```

Verify:

```bash
# 1. The worker advertises GPU capacity
kubectl get nodes -o custom-columns=NAME:.metadata.name,GPU:'.status.capacity.nvidia\.com/gpu'

# 2. FGO's pods are running
kubectl get pods --namespace gpu-operator

# 3. A GPU workspace pod schedules (not Pending) and sees a fake GPU
kubectl exec --namespace <namespace> <workspace-pod> --container main -- nvidia-smi
```

> [!NOTE]
>
> FGO is for scheduling only. It provides the `nvidia.com/gpu` resource and a fake `nvidia-smi`, but there is no real device and no NVML/CUDA inside the pod, so frameworks see no GPU (e.g. `torch.cuda.is_available()` returns `False`).
>
> The `nvidia-smi` output is synthetic as well: by default, a running pod reports 100% utilization and all GPU memory in use, even when idle. To simulate a different load, set the `run.ai/simulated-gpu-utilization` pod annotation (e.g. `"10-30"` for 10–30%), for example via `spec.podMetadata.annotations` of the `big_gpu` podConfig in the WorkspaceKind.
>
> Do not co-install FGO alongside a real NVIDIA GPU operator or device plugin.

Teardown:

If you want to not use the fake gpu operator at some point we recommend you to re-setup your tilt development setup.

### Tilt - Clean Up

When you are done developing with Tilt, you can stop it and clean up the resources.

```bash
# In the terminal where Tilt is running, press Ctrl+C

# or in another terminal
# (from the root of the repository)
cd developing
make tilt-down
```

What this does:

- Stop all Tilt-managed resources
- Clean up deployments (but not the namespace)

If you want to completely remove the Kind cluster, you can do so with:

```bash
kind delete cluster --name tilt
```

If you used `ENABLE_REGISTRY=true`, also remove the local registry container:

```bash
docker rm -f kubeflow-registry  # or: podman rm -f kubeflow-registry
```

## Tilt - Troubleshooting

It tilt fails to start, check the logs in the Tilt UI for specific error messages.

Alternatively, you can try building the components manually to identify issues:

```bash
# test controller build
# (from the root of the repository)
cd workspaces/controller
make build

# test backend build
# (from the root of the repository)
cd workspaces/backend
make build

# test frontend build
# (from the root of the repository)
cd workspaces/frontend
npm ci
npm run build:prod
```

> [!TIP]
>
> If you see the following error while `Tilt` is trying to build an image:
> 
> ```text
> Build Failed: failed to dial gRPC: unable to upgrade to h2c, received 404
> ```
> 
> Try disabling Docker BuildKit support in the terminal where you are running `make tilt-up`:
> ```bash
> export DOCKER_BUILDKIT=0
> ```

> [!TIP]
> 
> If you encounter other strange issues.
> 
> Try deleting the Kind cluster and starting fresh:
> 
> ```bash
> kind delete cluster --name tilt
> ```

## Developing Locally

If you prefer to develop without Tilt, you can set up your environment to build and run the Kubeflow Notebooks v2 controller locally.

> [!WARNING]
> 
> When developing locally, it can be challenging to configure the webhooks correctly as they will be running on your local machine rather than inside the cluster.
> As webhooks are critical to the behavior of Kubeflow Notebooks v2, make sure you are aware of this limitation.

### Local - Prerequisites

Before developing locally, ensure you have the following installed:

- [Go](https://golang.org/doc/install) - v1.21.0 or later (for controller and backend)
- [Node.js](https://nodejs.org/) - v26.x (for frontend)

### Local - Quick Start

Each component has a `Makefile` or `package.json` to help with building, testing, and running the component locally.
You should start by reviewing the these files in each component directory.

We welcome contributions to improve the local development experience, please open an issue or PR!
