# Variables
CLUSTER_NAME := tilt
KIND_CONTEXT := kind-$(CLUSTER_NAME)

# Location to install dependencies to
LOCALBIN ?= $(shell pwd)/bin
$(LOCALBIN):
	mkdir -p $(LOCALBIN)

# Tool Binaries
KUSTOMIZE ?= $(LOCALBIN)/kustomize
KIND ?= $(LOCALBIN)/kind

# Tool Versions
KUSTOMIZE_VERSION ?= v5.5.0
# NOTE: keep in sync with KIND_VERSION in testing/Makefile
#       and the kind-action `version` in .github/workflows
#       (kindest/node v1.37 requires kind v0.32.0 or newer)
KIND_VERSION ?= v0.33.0

# Options passed to the setup scripts and the Tiltfile.
# They can be persisted in an optional, gitignored config file (see tilt-config.mk.example).
# The config file uses `?=`, so the precedence is:
# command line (make VAR=x) > environment (VAR=x make) > config file > built-in defaults.
TILT_CONFIG_FILE := tilt-config.mk
TILT_CONFIG_VARS := ENABLE_FRONTEND ENABLE_DASHBOARD ENABLE_PROMETHEUS ENABLE_METRICS_SERVER KIND_EXPERIMENTAL_PROVIDER ENABLE_REGISTRY ENABLE_FAKE_GPU

-include $(TILT_CONFIG_FILE)

# Make keeps whitespace before an inline comment, which would corrupt values from the config file
$(foreach v,$(TILT_CONFIG_VARS),$(if $(filter file,$(origin $(v))),$(eval $(v) := $(strip $($(v))))))

# Only export options that are set: exporting an undefined variable would pass an empty
# string to the scripts/Tiltfile and override their built-in defaults
# (e.g., KIND_EXPERIMENTAL_PROVIDER=podman for podman support)
export $(foreach v,$(TILT_CONFIG_VARS),$(if $($(v)),$(v)))

# Print the effective value and source of each option
.PHONY: show-config
show-config:
	@echo "Config file: $(TILT_CONFIG_FILE) ($(if $(wildcard $(TILT_CONFIG_FILE)),found,not found))"
	@$(foreach v,$(TILT_CONFIG_VARS),printf '  %-28s %-10s (%s)\n' '$(v)' '$(if $($(v)),$($(v)),$(if $(filter environment command line,$(origin $(v))),"",<unset>))' '$(patsubst file,$(TILT_CONFIG_FILE),$(patsubst undefined,default,$(origin $(v))))';)

# Check if tilt is installed
.PHONY: check-tilt
check-tilt:
	@if ! command -v tilt >/dev/null 2>&1; then \
		echo "ERROR: tilt is not installed. Please install tilt first:"; \
		echo "  curl -fsSL https://raw.githubusercontent.com/tilt-dev/tilt/master/scripts/install.sh | bash"; \
		echo "  or visit: https://docs.tilt.dev/install.html"; \
		exit 1; \
	fi

# Ensure kind cluster exists and context is set before running tilt
.PHONY: setup-kind
setup-kind: kind
	@echo "Setting up Kind cluster..."
	@if [ -n "$$KIND_EXPERIMENTAL_PROVIDER" ]; then \
		echo "Using KIND_EXPERIMENTAL_PROVIDER=$$KIND_EXPERIMENTAL_PROVIDER"; \
	fi
	@export PATH="$(LOCALBIN):$$PATH" && ./scripts/setup-kind.sh

# Install cert-manager (depends on kind cluster being set up)
.PHONY: setup-cert-manager
setup-cert-manager:
	@echo "Setting up cert-manager..."
	@export PATH="$(LOCALBIN):$$PATH" && ./scripts/setup-cert-manager.sh

# Install Istio and gateway resources (depends on cert-manager for TLS certificates)
.PHONY: setup-istio
setup-istio: setup-cert-manager
	@echo "Setting up Istio..."
	@export PATH="$(LOCALBIN):$$PATH" && ./scripts/setup-istio.sh

# Install Prometheus for metrics verification (optional, depends on kind cluster)
.PHONY: setup-prometheus
setup-prometheus:
	@echo "Setting up Prometheus..."
	@export PATH="$(LOCALBIN):$$PATH" && ./scripts/setup-prometheus.sh

# Install metrics-server for `kubectl top` verification (optional, gated by ENABLE_METRICS_SERVER)
.PHONY: setup-metrics-server
setup-metrics-server:
	@echo "Setting up metrics-server..."
	@export PATH="$(LOCALBIN):$$PATH" && ./scripts/setup-metrics-server.sh

# Install the fake-gpu-operator to simulate GPUs (optional, gated by ENABLE_FAKE_GPU)
.PHONY: setup-fake-gpu-operator
setup-fake-gpu-operator:
	@echo "Setting up fake-gpu-operator..."
	@export PATH="$(LOCALBIN):$$PATH" && ./scripts/setup-fake-gpu-operator.sh

# Run tilt up with kind cluster, cert-manager, and Istio setup
# NOTE: We explicitly export $PATH here so that tilt finds the `kind` binary from the local `bin/` directory
.PHONY: tilt-up
tilt-up: kustomize check-tilt setup-kind setup-istio setup-prometheus setup-metrics-server setup-fake-gpu-operator
	@echo "Starting Tilt..."
	@export PATH="$(LOCALBIN):$$PATH" && tilt up

# Stop Tilt
.PHONY: tilt-down
tilt-down: check-tilt kustomize
	@echo "Stopping Tilt..."
	@tilt down

# Install kustomize
.PHONY: kustomize
kustomize: $(KUSTOMIZE)
$(KUSTOMIZE): $(LOCALBIN)
	$(call go-install-tool,$(KUSTOMIZE),sigs.k8s.io/kustomize/kustomize/v5,$(KUSTOMIZE_VERSION))

# Install kind
.PHONY: kind
kind: $(KIND)
$(KIND): $(LOCALBIN)
	$(call go-install-tool,$(KIND),sigs.k8s.io/kind,$(KIND_VERSION))

# go-install-tool will 'go install' any package with custom target and name of binary, if it doesn't exist
# $1 - target path with name of binary
# $2 - package url which can be installed
# $3 - specific version of package
# $4 - (optional) extra ldflags to set with the installation
define go-install-tool
@[ -f "$(1)-$(3)" ] || { \
set -e; \
package=$(2)@$(3) ;\
ldflags=$(4) ;\
echo "Downloading $${package}" ;\
rm -f $(1) || true ;\
GOBIN=$(LOCALBIN) go install $${ldflags:+-ldflags "$${ldflags}"} $${package} ;\
mv $(1) $(1)-$(3) ;\
} ;\
ln -sf $(1)-$(3) $(1)
endef

# Remove downloaded tool binaries
.PHONY: clean
clean:
	rm -rf $(LOCALBIN)
	@echo "INFO: '$(LOCALBIN)' successfully cleaned."
