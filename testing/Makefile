GIT_COMMIT     := $(shell git rev-parse HEAD)
GIT_TREE_STATE := $(shell test -n "`git status --porcelain`" && echo "-dirty" || echo "")

# Image URL to use all building/pushing image targets
REGISTRY ?= ghcr.io/kubeflow/notebooks
TAG ?= sha-$(GIT_COMMIT)$(GIT_TREE_STATE)

CONTROLLER_NAME ?= workspaces-controller
CONTROLLER_IMG ?= $(REGISTRY)/$(CONTROLLER_NAME):$(TAG)

BACKEND_NAME ?= workspaces-backend
BACKEND_IMG ?= $(REGISTRY)/$(BACKEND_NAME):$(TAG)

FRONTEND_NAME ?= workspaces-frontend
FRONTEND_IMG ?= $(REGISTRY)/$(FRONTEND_NAME):$(TAG)

WORKSPACES_NAMESPACE ?= kubeflow-workspaces

# Redeploying uncommitted changes reuses the same "-dirty" tag, so the Deployment spec is
# unchanged and nothing rolls out. Restart it so the pods run the image just loaded.
define restart-deployment
	kubectl -n $(WORKSPACES_NAMESPACE) rollout restart deployment/$(1)
	kubectl -n $(WORKSPACES_NAMESPACE) rollout status deployment/$(1) --timeout=180s
endef

KIND_CLUSTER_NAME ?= local-e2e
export KIND_CLUSTER_NAME
# The Cypress context guard only allows this cluster unless told otherwise.
E2E_ALLOWED_CONTEXTS ?= kind-$(KIND_CLUSTER_NAME)
export E2E_ALLOWED_CONTEXTS

# Setting SHELL to bash allows bash commands to be executed by recipes.
# Options are set to exit when a recipe line exits non-zero or a piped command fails.
SHELL = /usr/bin/env bash -o pipefail
.SHELLFLAGS = -ec

# Export KIND_EXPERIMENTAL_PROVIDER to honor it if set in user's environment
# (e.g., KIND_EXPERIMENTAL_PROVIDER=podman for podman support)
export KIND_EXPERIMENTAL_PROVIDER

##@ General

# The help target prints out all targets with their descriptions organized
# beneath their categories. The categories are represented by '##@' and the
# target descriptions by '##'. The awk command is responsible for reading the
# entire set of makefiles included in this invocation, looking for lines of the
# file as xyz: ## something, and then pretty-format the target and help. Then,
# if there's a line with ##@ something, that gets pretty-printed as a category.
# More info on the usage of ANSI control characters for terminal formatting:
# https://en.wikipedia.org/wiki/ANSI_escape_code#SGR_parameters
# More info on the awk command:
# http://linuxcommand.org/lc3_adv_awk.php

.PHONY: help
help: ## Display this help.
	@awk 'BEGIN {FS = ":.*##"; printf "\nUsage:\n  make \033[36m<target>\033[0m\n"} /^[a-zA-Z_0-9-]+:.*?##/ { printf "  \033[36m%-15s\033[0m %s\n", $$1, $$2 } /^##@/ { printf "\n\033[1m%s\033[0m\n", substr($$0, 5) } ' $(MAKEFILE_LIST)

##@ Deployment

.PHONY: setup-kind
setup-kind: check-kubectl kind ## Create a Kind cluster for e2e testing.
	PATH="$(LOCALBIN):$$PATH" bash scripts/setup-kind.sh

.PHONY: setup-deps
setup-deps: check-kubectl check-kind-context ## Install cluster dependencies (cert-manager and Istio).
	bash scripts/setup-cert-manager.sh
	bash scripts/setup-istio.sh

.PHONY: setup-cluster
setup-cluster: setup-kind setup-deps ## Set up a complete kind cluster with cert-manager and Istio.

.PHONY: teardown-cluster
teardown-cluster: kind ## Delete the Kind cluster.
	$(KIND) delete cluster --name $(KIND_CLUSTER_NAME)

.PHONY: deploy-controller
deploy-controller: kind check-kind-context ## Build and deploy the controller.
	$(MAKE) -C ../workspaces/controller docker-build IMG=$(CONTROLLER_IMG)
	$(KIND) load docker-image $(CONTROLLER_IMG) --name $(KIND_CLUSTER_NAME)
	$(MAKE) -C ../workspaces/controller deploy IMG=$(CONTROLLER_IMG)
	$(call restart-deployment,$(CONTROLLER_NAME))

.PHONY: deploy-backend
deploy-backend: kind check-kind-context ## Build and deploy the backend.
	$(MAKE) -C ../workspaces/backend docker-build IMG=$(BACKEND_IMG)
	$(KIND) load docker-image $(BACKEND_IMG) --name $(KIND_CLUSTER_NAME)
	$(MAKE) -C ../workspaces/backend deploy IMG=$(BACKEND_IMG)
	$(call restart-deployment,$(BACKEND_NAME))

.PHONY: deploy-frontend
deploy-frontend: kind check-kind-context ## Build and deploy the frontend.
	$(MAKE) -C ../workspaces/frontend docker-build IMG=$(FRONTEND_IMG) DEPLOYMENT_MODE=standalone
	$(KIND) load docker-image $(FRONTEND_IMG) --name $(KIND_CLUSTER_NAME)
	$(MAKE) -C ../workspaces/frontend deploy IMG=$(FRONTEND_IMG)
	$(call restart-deployment,$(FRONTEND_NAME))

.PHONY: deploy-all
deploy-all: deploy-controller deploy-backend deploy-frontend ## Deploy all components.

##@ E2E Tests

.PHONY: cluster-readiness
cluster-readiness: check-kind-context ## Verify all components are deployed and responding.
	@bash scripts/cluster-readiness.sh

# Optional: a single spec (or glob), relative to testing/e2e, e.g.
#   make test-headless SPEC=cypress/tests/workspace/user/list.cy.ts
SPEC ?=

.PHONY: test-headless
test-headless: check-kind-context ## Run Cypress e2e tests headless against deployed stack (SPEC=<path> for one spec).
	@bash scripts/run-e2e.sh run $(if $(SPEC),--spec "$(SPEC)")

.PHONY: test-interactive
test-interactive: check-kind-context ## Open the interactive Cypress runner against deployed stack.
	@bash scripts/run-e2e.sh open

.PHONY: e2e
e2e: setup-cluster deploy-all cluster-readiness test-headless ## Run full e2e pipeline: cluster setup, deploy, and test.

##@ Dependencies

## Location to install dependencies to
LOCALBIN ?= $(shell pwd)/bin
$(LOCALBIN):
	mkdir -p $(LOCALBIN)

## Tool Binaries
KIND ?= $(LOCALBIN)/kind

## Tool Versions
# NOTE: keep in sync with KIND_VERSION in developing/Makefile and the kind-action
#       `version` in .github/workflows (kindest/node v1.37 requires kind v0.32.0 or newer)
KIND_VERSION ?= v0.33.0

.PHONY: kind
kind: $(KIND) ## Download kind locally if necessary.
$(KIND): $(LOCALBIN)
	$(call go-install-tool,$(KIND),sigs.k8s.io/kind,$(KIND_VERSION))

.PHONY: check-kind-context
check-kind-context: ## Verify that the current kubectl context is set to the expected kind cluster.
	@{ \
		current_context=$$(kubectl config current-context); \
		expected_context="kind-$(KIND_CLUSTER_NAME)"; \
		if [ "$$current_context" != "$$expected_context" ]; then \
			echo "ERROR: Current kubectl context is '$$current_context', but expected '$$expected_context'."; \
			echo "ERROR: switch to the correct context using: kubectl config use-context $$expected_context"; \
			exit 1; \
		fi; \
	}

.PHONY: check-kubectl
check-kubectl: ## Verify that kubectl is available in PATH.
	@command -v kubectl >/dev/null 2>&1 || { \
		echo "ERROR: kubectl is not found in PATH. Please install kubectl."; \
		exit 1; \
	}

# go-install-tool will 'go install' any package with custom target and name of binary, if it doesn't exist
# $1 - target path with name of binary
# $2 - package url which can be installed
# $3 - specific version of package
define go-install-tool
@[ -f "$(1)-$(3)" ] || { \
set -e; \
package=$(2)@$(3) ;\
echo "Downloading $${package}" ;\
rm -f $(1) || true ;\
GOBIN=$(LOCALBIN) go install $${package} ;\
mv $(1) $(1)-$(3) ;\
} ;\
ln -sf $(1)-$(3) $(1)
endef

.PHONY: clean
clean: ## Remove downloaded tool binaries.
	rm -rf $(LOCALBIN)
	@echo "INFO: '$(LOCALBIN)' successfully cleaned."
