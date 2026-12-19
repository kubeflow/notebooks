#!/usr/bin/env bash

# Setup script for cert-manager
# This script checks if cert-manager is installed and installs it if needed.

set -euo pipefail

# Use LTS version of cert-manager
# NOTE: ensure the following files use the same version when updating:
#  - developing/scripts/setup-istio.sh
#  - testing/scripts/setup-istio.sh
#  - workspaces/controller/test/utils/certmanager.go
CERT_MANAGER_VERSION="v1.20.5"
CERT_MANAGER_URL="https://github.com/jetstack/cert-manager/releases/download/${CERT_MANAGER_VERSION}/cert-manager.yaml"

# Check if cert-manager is already installed
if kubectl get crd certificates.cert-manager.io >/dev/null 2>&1; then
  echo "Cert-manager is already installed"
else
  echo "Installing cert-manager ${CERT_MANAGER_VERSION}..."
  kubectl apply -f "${CERT_MANAGER_URL}"
fi

echo "Waiting for cert-manager to be ready..."
# Wait for cert-manager webhook to be ready (this is the critical component)
kubectl wait --for=condition=ready pod \
  -l app.kubernetes.io/instance=cert-manager \
  -n cert-manager \
  --timeout=120s

kubectl wait deployment.apps --for condition=Available \
  --selector app.kubernetes.io/instance=cert-manager \
  --all-namespaces \
  --timeout=120s

kubectl wait endpointslice \
  --for="jsonpath=endpoints[0].targetRef.kind=Pod" \
  --selector app.kubernetes.io/instance=cert-manager \
  --all-namespaces \
  --timeout=120s

# Also wait for the CRDs to be established
kubectl wait --for=condition=established crd/certificates.cert-manager.io --timeout=60s
kubectl wait --for=condition=established crd/issuers.cert-manager.io --timeout=60s
kubectl wait --for=condition=established crd/clusterissuers.cert-manager.io --timeout=60s

echo "Cert-manager setup complete"
