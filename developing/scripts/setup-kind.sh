#!/usr/bin/env bash
# Setup script for Kind cluster
# This script checks if a Kind cluster exists and creates it if needed

set -euo pipefail

CLUSTER_NAME="tilt"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEVELOPING_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
KIND_CONFIG="${DEVELOPING_DIR}/kind-1-35.yaml"
LOCALBIN="${DEVELOPING_DIR}/bin"

# Opt-in local container registry
ENABLE_REGISTRY="${ENABLE_REGISTRY:-false}"
REGISTRY_NAME="kubeflow-registry"
# NOTE: fully-qualified image name is required for Podman short-name resolution
# NOTE: changing the image makes ctlptl recreate the registry, dropping its cached layers
REGISTRY_IMAGE="docker.io/library/registry:2.8.3"
# NOTE: pinned so the host-side registry address (and the Podman insecure-registry entry it needs) is stable
# NOTE: changing the port makes ctlptl recreate the registry, dropping its cached layers
REGISTRY_PORT="${REGISTRY_PORT:-5001}"
CTLPTL_VERSION="0.9.6"

# Succeeds if registries.conf content on stdin marks the given location (host:port) as insecure.
registry_is_insecure() {
  awk -v loc="$1" '
    function flush() { if (matched && insecure) found = 1; matched = 0; insecure = 0 }
    /^[[:space:]]*\[/ { flush() }
    /^[[:space:]]*(location|prefix)[[:space:]]*=/ {
      v = $0; sub(/#.*/, "", v); sub(/^[^=]*=/, "", v); gsub(/[" \t]/, "", v); gsub(sprintf("%c", 39), "", v)
      if (v == loc) matched = 1
    }
    /^[[:space:]]*insecure[[:space:]]*=[[:space:]]*true/ { insecure = 1 }
    END { flush(); exit !found }
  '
}

# Podman (unlike Docker) requires an explicit registries.conf entry to push to a plain-HTTP registry on localhost.
check_podman_insecure_registry() {
  local location="localhost:${REGISTRY_PORT}"
  local read_conf='for f in /etc/containers/registries.conf /etc/containers/registries.conf.d/*.conf "${HOME}"/.config/containers/registries.conf "${HOME}"/.config/containers/registries.conf.d/*.conf; do [ -f "$f" ] && cat "$f" && echo; done; true'
  local conf tee_cmd
  if [[ "$(uname -s)" == "Darwin" ]]; then
    conf="$(podman machine ssh "${read_conf}" 2>/dev/null || true)"
    tee_cmd='podman machine ssh "sudo tee /etc/containers/registries.conf.d/kubeflow-registry.conf"'
  else
    conf="$(sh -c "${read_conf}")"
    tee_cmd='sudo tee /etc/containers/registries.conf.d/kubeflow-registry.conf'
  fi

  if registry_is_insecure "${location}" <<<"${conf}"; then
    return 0
  fi

  echo "ERROR: Podman is not configured to push to the local registry '${location}' over plain HTTP."
  echo "       Tilt image pushes would fail with 'server gave HTTP response to HTTPS client'."
  echo ""
  echo "Run this once (requires sudo), then re-run 'make tilt-up':"
  echo ""
  echo "  cat <<'EOF' | ${tee_cmd}"
  echo "[[registry]]"
  echo "location = \"${location}\""
  echo "insecure = true"
  echo "EOF"
  echo ""
  echo "If you previously added an entry for another port, you can remove it."
  exit 1
}

# Check if kind command exists
if ! command -v kind >/dev/null 2>&1; then
  echo "ERROR: kind is not installed. Please install kind first:"
  echo "  brew install kind  # macOS"
  echo "  or visit: https://kind.sigs.k8s.io/docs/user/quick-start/#installation"
  exit 1
fi

if [[ "${ENABLE_REGISTRY}" == "true" ]]; then
  if ! [[ "${REGISTRY_PORT}" =~ ^[0-9]+$ ]] || (( REGISTRY_PORT < 1 || REGISTRY_PORT > 65535 )); then
    echo "ERROR: REGISTRY_PORT must be a port number (1-65535), got '${REGISTRY_PORT}'"
    exit 1
  fi

  CTLPTL="${LOCALBIN}/ctlptl-${CTLPTL_VERSION}"
  if [[ ! -x "${CTLPTL}" ]]; then
    echo "INFO: Installing ctlptl ${CTLPTL_VERSION}..."
    GOBIN="${LOCALBIN}" go install "github.com/tilt-dev/ctlptl/cmd/ctlptl@v${CTLPTL_VERSION}"
    mv "${LOCALBIN}/ctlptl" "${CTLPTL}"
  fi

  # NOTE: on macOS, ctlptl mistakes Podman's Docker-compatible socket for Docker Desktop,
  #       so point it at Podman's native API socket instead
  if [[ "${KIND_EXPERIMENTAL_PROVIDER:-}" == "podman" && "$(uname -s)" == "Darwin" && -z "${DOCKER_HOST:-}" ]]; then
    PODMAN_SOCKET="$(podman machine inspect --format '{{.ConnectionInfo.PodmanSocket.Path}}' 2>/dev/null || true)"
    if [[ -S "${PODMAN_SOCKET}" ]]; then
      export DOCKER_HOST="unix://${PODMAN_SOCKET}"
    else
      echo "ERROR: Could not resolve the Podman machine API socket (is the Podman machine running?)"
      exit 1
    fi
  fi

  if [[ "${KIND_EXPERIMENTAL_PROVIDER:-}" == "podman" ]]; then
    check_podman_insecure_registry
  fi

  # NOTE: ctlptl recreates a stopped registry (losing its cached layers), so start it first
  "${KIND_EXPERIMENTAL_PROVIDER:-docker}" start "${REGISTRY_NAME}" >/dev/null 2>&1 || true

  echo "Ensuring Kind cluster '${CLUSTER_NAME}' is configured with local registry '${REGISTRY_NAME}'..."
  "${CTLPTL}" apply -f - <<EOF
apiVersion: ctlptl.dev/v1alpha1
kind: Registry
name: ${REGISTRY_NAME}
image: ${REGISTRY_IMAGE}
port: ${REGISTRY_PORT}
---
apiVersion: ctlptl.dev/v1alpha1
kind: Cluster
product: kind
name: kind-${CLUSTER_NAME}
registry: ${REGISTRY_NAME}
kindV1Alpha4Cluster:
$(sed 's/^/  /' "${KIND_CONFIG}")
EOF
  echo "Kind cluster and local registry ready"
elif ! kind get clusters 2>/dev/null | grep -q "^${CLUSTER_NAME}$"; then
  echo "Creating Kind cluster '${CLUSTER_NAME}' with config from ${KIND_CONFIG}..."
  kind create cluster --name "${CLUSTER_NAME}" --config "${KIND_CONFIG}" --wait 60s
  echo "Kind cluster created successfully"
else
  echo "Kind cluster '${CLUSTER_NAME}' already exists"
fi

# Ensure kubectl context is set to the Kind cluster
kubectl config use-context "kind-${CLUSTER_NAME}" || {
  echo "ERROR: Failed to set kubectl context to kind-${CLUSTER_NAME}"
  exit 1
}

# Configure StorageClasses with Notebooks labels and annotations
echo "Configuring StorageClasses for the Notebooks UI..."

# Label and annotate the default 'standard' StorageClass
kubectl label storageclass standard \
  "workspaces.kubeflow.org/can-use=true" \
  --overwrite
kubectl annotate storageclass standard \
  "workspaces.kubeflow.org/display-name=Standard (Local Path)" \
  "workspaces.kubeflow.org/description=Local path provisioner for development. Data is stored on the node and not replicated." \
  --overwrite

# Create an additional 'premium-local' StorageClass (same provisioner, but not usable, for testing)
kubectl apply -f - <<EOF
apiVersion: storage.k8s.io/v1
kind: StorageClass
metadata:
  name: premium-local
  labels:
    workspaces.kubeflow.org/can-use: "false"
  annotations:
    workspaces.kubeflow.org/display-name: "Premium Local (Local Path)"
    workspaces.kubeflow.org/description: "Simulated premium storage for development. Not enabled for use."
provisioner: rancher.io/local-path
reclaimPolicy: Delete
volumeBindingMode: WaitForFirstConsumer
EOF

echo "Kind cluster setup complete"
