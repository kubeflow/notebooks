/*
Copyright 2024.

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
*/

package e2e

import (
	"fmt"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/kubeflow/notebooks/workspaces/controller/test/utils"

	appsv1 "k8s.io/api/apps/v1"
	corev1 "k8s.io/api/core/v1"

	. "github.com/onsi/ginkgo/v2"
	. "github.com/onsi/gomega"

	kubefloworgv1beta1 "github.com/kubeflow/notebooks/workspaces/controller/api/v1beta1"
)

const (
	// controller configs
	controllerNamespace = "kubeflow-workspaces"
	controllerImage     = "ghcr.io/kubeflow/notebooks/workspaces-controller:latest"

	// workspace configs
	workspaceNamespace = "workspace-test"
	workspaceName      = "jupyterlab-workspace"
	workspacePortInt   = 8888
	workspacePortId    = "jupyterlab"

	// workspacekind configs
	workspaceKindName = "jupyterlab"

	// statefulSetMetadata configured on the sample WorkspaceKind
	//  - see manifests/kustomize/samples/jupyterlab_v1beta1_workspacekind.yaml
	stsMetadataLabelKey        = "my-workspace-kind-sts-label"
	stsMetadataLabelValue      = "my-value"
	stsMetadataAnnotationKey   = "my-workspace-kind-sts-annotation"
	stsMetadataAnnotationValue = "my-value"

	// serviceAccount.metadata configured on the sample WorkspaceKind
	//  - see manifests/kustomize/samples/jupyterlab_v1beta1_workspacekind.yaml
	saMetadataLabelKey        = "my-workspace-kind-sa-label"
	saMetadataLabelValue      = "my-value"
	saMetadataAnnotationKey   = "my-workspace-kind-sa-annotation"
	saMetadataAnnotationValue = "my-value"

	// curl image
	curlImage = "curlimages/curl:8.9.1"

	// how long to wait in "Eventually" blocks
	timeout = time.Second * 180

	// how long to wait in "Consistently" blocks
	duration = time.Second * 10

	// how frequently to poll for conditions
	interval = time.Second * 1

	// activity rules test configs
	//  - we use a dedicated WorkspaceKind/Workspace with a short probe interval and a
	//    podExec probe that always reports inactivity, so that pause triggers quickly
	activityWorkspaceKindName = "jupyterlab-activity"
	activityWorkspaceName     = "jupyterlab-workspace-activity"

	// how long to wait for the workspace to be paused
	//  - the podExec probe reports an old last_activity, so the workspace becomes eligible
	//    shortly after minRunningSeconds elapses (subject to minProbeIntervalSeconds)
	activityTimeout = time.Second * 300

	// exemption test configs
	exemptionWorkspaceKindName = "jupyterlab-exemption"
	exemptionWorkspaceName     = "jupyterlab-workspace-exemption"

	// failing probe test configs
	failingProbeWorkspaceKindName = "jupyterlab-failing-probe"
	failingProbeWorkspaceName     = "jupyterlab-workspace-failing-probe"

	// stale activity test configs
	staleWorkspaceKindName = "jupyterlab-stale"
	staleWorkspaceName     = "jupyterlab-workspace-stale"

	// has_activity: false test configs
	hasActivityFalseWorkspaceKindName = "jupyterlab-has-activity-false"
	hasActivityFalseWorkspaceName     = "jupyterlab-workspace-has-activity-false"

	// warning events test configs
	warningWorkspaceKindName = "jupyterlab-warning"
	warningPodWorkspaceName  = "jupyterlab-workspace-pod-warning"
	warningStsWorkspaceName  = "jupyterlab-workspace-sts-warning"
	warningSecretName        = "missing-warning-secret"
	stsWarningQuotaName      = "sts-warning-quota"

	// `--watch-warning-events=false` (kill switch) test configs
	warningOffWorkspaceKindName = "jupyterlab-warning-off"
	warningOffWorkspaceName     = "jupyterlab-workspace-warning-off"
	warningOffSecretName        = "missing-warning-off-secret"

	// the controller Deployment, and the env var which backs the `--watch-warning-events` flag
	controllerDeploymentName = "workspaces-controller"
	watchWarningEventsEnvVar = "WATCH_WARNING_EVENTS"

	// how long to wait while asserting that NO event-driven reconcile happens
	//  - a Workspace in the Error state is not requeued, and a Pod stuck on a failed volume mount
	//    is not updated, so the only thing that could reconcile it in this window is an Event watch
	noReconcileDuration = time.Second * 10
)

var (
	projectDir = ""
)

var _ = Describe("controller", Ordered, func() {

	BeforeAll(func() {
		projectDir, _ = utils.GetProjectDir()

		By("creating the controller namespace")
		cmd := exec.Command("kubectl", "create", "ns", controllerNamespace)
		_, _ = utils.Run(cmd) // ignore errors because namespace may already exist

		By("creating the workspace namespace")
		cmd = exec.Command("kubectl", "create", "ns", workspaceNamespace)
		_, _ = utils.Run(cmd) // ignore errors because namespace may already exist

		By("labeling namespaces for Istio injection")
		err := utils.LabelNamespaceForIstioInjection(controllerNamespace)
		ExpectWithOffset(1, err).NotTo(HaveOccurred())

		err = utils.LabelNamespaceForIstioInjection(workspaceNamespace)
		ExpectWithOffset(1, err).NotTo(HaveOccurred())

		By("creating common workspace resources")
		cmd = exec.Command("kubectl", "apply",
			"-k", filepath.Join(projectDir, "manifests/kustomize/samples/common"),
			"-n", workspaceNamespace,
		)
		_, err = utils.Run(cmd)
		ExpectWithOffset(1, err).NotTo(HaveOccurred())

		By("installing CRDs")
		cmd = exec.Command("make", "install")
		_, err = utils.Run(cmd)
		ExpectWithOffset(1, err).NotTo(HaveOccurred())

		By("deploying the workspaces-controller")
		cmd = exec.Command("make", "deploy", fmt.Sprintf("IMG=%s", controllerImage))
		_, err = utils.Run(cmd)
		ExpectWithOffset(1, err).NotTo(HaveOccurred())

		By("waiting for the webhook certificate to be ready")
		waitForWebhookCert := func(g Gomega) {
			// First check if cert-manager has processed the Certificate resource
			cmd := exec.Command("kubectl", "wait", "certificate",
				"workspaces-serving-cert",
				"-n", controllerNamespace,
				"--for=condition=Ready",
				fmt.Sprintf("--timeout=%s", timeout),
			)
			_, err := utils.Run(cmd)
			g.Expect(err).NotTo(HaveOccurred(), "Certificate resource not ready")

			// Also verify the secret was created
			cmd = exec.Command("kubectl", "get", "secret",
				"webhook-server-cert",
				"-n", controllerNamespace,
			)
			_, err = utils.Run(cmd)
			g.Expect(err).NotTo(HaveOccurred(), "webhook-server-cert secret not found")
		}
		Eventually(waitForWebhookCert, timeout, interval).Should(Succeed())

		By("validating that the workspaces-controller pod is running as expected")
		var controllerPodName string
		verifyControllerUp := func(g Gomega) {
			// Get controller pod name
			cmd := exec.Command("kubectl", "get", "pods",
				"-l", "app.kubernetes.io/component=controller-manager",
				"-n", controllerNamespace,
				"-o", "go-template={{ range .items }}"+
					"{{ if not .metadata.deletionTimestamp }}"+
					"{{ .metadata.name }}"+
					"{{ \"\\n\" }}{{ end }}{{ end }}",
			)
			podOutput, err := utils.Run(cmd)
			g.Expect(err).NotTo(HaveOccurred(), "failed to get workspaces-controller pod")

			// Ensure only 1 controller pod is running
			podNames := utils.GetNonEmptyLines(podOutput)
			g.Expect(podNames).To(HaveLen(1), "expected 1 controller pod running")
			controllerPodName = podNames[0]
			g.Expect(controllerPodName).To(ContainSubstring("workspaces-controller"))

			// Validate controller pod status
			cmd = exec.Command("kubectl", "get", "pods",
				controllerPodName,
				"-n", controllerNamespace,
				"-o", "jsonpath={.status.phase}",
			)
			statusPhase, err := utils.Run(cmd)
			g.Expect(err).NotTo(HaveOccurred())
			g.Expect(statusPhase).To(BeEquivalentTo(corev1.PodRunning), "Incorrect workspaces-controller pod phase")
		}
		Eventually(verifyControllerUp, timeout, interval).Should(Succeed())

	})

	AfterAll(func() {
		By("deleting sample Workspace")
		cmd := exec.Command("kubectl", "delete", "-f",
			filepath.Join(projectDir, "manifests/kustomize/samples/jupyterlab_v1beta1_workspace.yaml"),
			"-n", workspaceNamespace,
			"--wait",
			fmt.Sprintf("--timeout=%s", timeout),
		)
		_, _ = utils.Run(cmd)

		By("deleting sample WorkspaceKind")
		cmd = exec.Command("kubectl", "delete",
			"-f", filepath.Join(projectDir, "manifests/kustomize/samples/jupyterlab_v1beta1_workspacekind.yaml"),
		)
		_, _ = utils.Run(cmd)

		By("deleting common workspace resources")
		cmd = exec.Command("kubectl", "delete",
			"-k", filepath.Join(projectDir, "manifests/kustomize/samples/common"),
			"-n", workspaceNamespace,
		)
		_, _ = utils.Run(cmd)

		By("deleting the controller")
		cmd = exec.Command("make", "undeploy")
		_, _ = utils.Run(cmd)

		By("deleting controller namespace")
		cmd = exec.Command("kubectl", "delete", "ns", controllerNamespace)
		_, _ = utils.Run(cmd)

		By("deleting workspace namespace")
		cmd = exec.Command("kubectl", "delete", "ns", workspaceNamespace)
		_, _ = utils.Run(cmd)

		By("deleting CRDs")
		cmd = exec.Command("make", "uninstall")
		_, _ = utils.Run(cmd)

	})

	Context("Operator", func() {

		It("should run successfully", func() {

			By("creating an instance of WorkspaceKind")
			createWorkspaceKindSample := func() error {
				cmd := exec.Command("kubectl", "apply",
					"-f", filepath.Join(projectDir, "manifests/kustomize/samples/jupyterlab_v1beta1_workspacekind.yaml"),
				)
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(createWorkspaceKindSample, timeout, interval).Should(Succeed())

			By("creating an instance of Workspace")
			createWorkspaceSample := func() error {
				cmd := exec.Command("kubectl", "apply",
					"-f", filepath.Join(projectDir, "manifests/kustomize/samples/jupyterlab_v1beta1_workspace.yaml"),
					"-n", workspaceNamespace,
				)
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(createWorkspaceSample, timeout, interval).Should(Succeed())

			By("validating that the workspace has 'Running' state")
			verifyWorkspaceState := func(g Gomega) error {
				cmd := exec.Command("kubectl", "get", "workspaces",
					workspaceName,
					"-n", workspaceNamespace,
					"-o", "jsonpath={.status.state}",
				)
				statusState, err := utils.Run(cmd)
				g.Expect(err).NotTo(HaveOccurred())

				// If the workspace is not in the "Running" state get the state message
				if statusState != string(kubefloworgv1beta1.WorkspaceStateRunning) {
					cmd = exec.Command("kubectl", "get", "workspaces",
						workspaceName,
						"-n", workspaceNamespace,
						"-o", "jsonpath={.status.stateMessage}",
					)
					statusStateMessage, err := utils.Run(cmd)
					g.Expect(err).NotTo(HaveOccurred())
					return fmt.Errorf("workspace in %s state with message: %s", statusState, statusStateMessage)
				}
				return nil
			}
			startTime := time.Now()
			Eventually(verifyWorkspaceState, timeout, interval).Should(Succeed())
			_, _ = fmt.Fprintf(GinkgoWriter, "workspace reached 'Running' state in %v\n", time.Since(startTime))

			By("validating that the workspace pod is running as expected")
			verifyWorkspacePod := func(g Gomega) {
				// Get workspace pod name
				cmd := exec.Command("kubectl", "get", "pods",
					"-l", fmt.Sprintf("workspaces.kubeflow.org/workspace-name=%s", workspaceName),
					"-n", workspaceNamespace,
					"-o", "go-template={{ range .items }}"+
						"{{ if not .metadata.deletionTimestamp }}"+
						"{{ .metadata.name }}"+
						"{{ \"\\n\" }}{{ end }}{{ end }}",
				)
				podOutput, err := utils.Run(cmd)
				g.Expect(err).NotTo(HaveOccurred())

				// Ensure only 1 workspace pod is running
				podNames := utils.GetNonEmptyLines(podOutput)
				g.Expect(podNames).To(HaveLen(1), "expected 1 workspace pod running")
				workspacePodName := podNames[0]
				g.Expect(workspacePodName).To(ContainSubstring(fmt.Sprintf("ws-%s", workspaceName)))

				// Validate workspace pod status
				cmd = exec.Command("kubectl", "get", "pods",
					workspacePodName,
					"-n", workspaceNamespace,
					"-o", "jsonpath={.status.phase}",
				)
				statusPhase, err := utils.Run(cmd)
				g.Expect(err).NotTo(HaveOccurred())
				g.Expect(statusPhase).To(BeEquivalentTo(corev1.PodRunning), "Incorrect workspace pod phase")
			}
			Eventually(verifyWorkspacePod, timeout, interval).Should(Succeed())

			By("validating that the workspace status contains owned Pod and StatefulSet names and UIDs")
			verifyWorkspaceOwnedResourceStatus := func(g Gomega) {
				// Get the workspace pod UID and name
				cmd := exec.Command("kubectl", "get", "pods",
					"-l", fmt.Sprintf("workspaces.kubeflow.org/workspace-name=%s", workspaceName),
					"-n", workspaceNamespace,
					"-o", "yaml",
				)
				var podList corev1.PodList
				err := utils.RunYAML(cmd, &podList)
				g.Expect(err).NotTo(HaveOccurred())
				g.Expect(podList.Items).NotTo(BeEmpty())
				expectedPod := podList.Items[0]

				// Get the workspace StatefulSet UID and name
				cmd = exec.Command("kubectl", "get", "statefulsets",
					"-l", fmt.Sprintf("workspaces.kubeflow.org/workspace-name=%s", workspaceName),
					"-n", workspaceNamespace,
					"-o", "yaml",
				)
				var stsList appsv1.StatefulSetList
				err = utils.RunYAML(cmd, &stsList)
				g.Expect(err).NotTo(HaveOccurred())
				g.Expect(stsList.Items).NotTo(BeEmpty())
				expectedSts := stsList.Items[0]

				// Check that Workspace status reflects these
				statusPodName, err := utils.GetWorkspaceJSONPath(
					workspaceName, workspaceNamespace, "{.status.podTemplatePod.name}")
				g.Expect(err).NotTo(HaveOccurred())
				g.Expect(statusPodName).To(Equal(expectedPod.Name))

				statusPodUID, err := utils.GetWorkspaceJSONPath(
					workspaceName, workspaceNamespace, "{.status.podTemplatePod.uid}")
				g.Expect(err).NotTo(HaveOccurred())
				g.Expect(statusPodUID).To(Equal(string(expectedPod.UID)))

				statusStsName, err := utils.GetWorkspaceJSONPath(
					workspaceName, workspaceNamespace, "{.status.podTemplateStatefulSet.name}")
				g.Expect(err).NotTo(HaveOccurred())
				g.Expect(statusStsName).To(Equal(expectedSts.Name))

				statusStsUID, err := utils.GetWorkspaceJSONPath(
					workspaceName, workspaceNamespace, "{.status.podTemplateStatefulSet.uid}")
				g.Expect(err).NotTo(HaveOccurred())
				g.Expect(statusStsUID).To(Equal(string(expectedSts.UID)))
			}
			Eventually(verifyWorkspaceOwnedResourceStatus, timeout, interval).Should(Succeed())

			By("validating that the workspace service was created")
			var workspaceSvcName string
			getServiceName := func(g Gomega) {
				// Get the workspace service name
				cmd := exec.Command("kubectl", "get", "services",
					"-l", fmt.Sprintf("workspaces.kubeflow.org/workspace-name=%s", workspaceName),
					"-n", workspaceNamespace,
					"-o", "go-template={{ range .items }}"+
						"{{ if not .metadata.deletionTimestamp }}"+
						"{{ .metadata.name }}"+
						"{{ \"\\n\" }}{{ end }}{{ end }}",
				)
				svcOutput, err := utils.Run(cmd)
				g.Expect(err).NotTo(HaveOccurred())

				// Ensure only 1 service is found
				svcNames := utils.GetNonEmptyLines(svcOutput)
				g.Expect(svcNames).To(HaveLen(1), "expected 1 service found")
				workspaceSvcName = svcNames[0]
				g.Expect(workspaceSvcName).To(ContainSubstring(fmt.Sprintf("ws-%s", workspaceName)))
			}
			Eventually(getServiceName, timeout, interval).Should(Succeed())

			By("validating that the workspace service endpoint is reachable")
			serviceEndpoint := fmt.Sprintf("http://%s:%d/workspace/connect/%s/%s/%s/lab",
				workspaceSvcName, workspacePortInt, workspaceNamespace, workspaceName, workspacePortId,
			)
			curlService := func() error {
				// NOTE: this command should exit with a non-zero status code if the HTTP status code is >= 400
				cmd := exec.Command("kubectl", "run",
					"tmp-curl", "-n", workspaceNamespace, "--labels", "sidecar.istio.io/inject=false",
					"--attach", "--command", fmt.Sprintf("--image=%s", curlImage), "--rm", "--restart=Never", "--",
					"curl", "-sSL", "-o", "/dev/null", "--fail-with-body", serviceEndpoint,
				)
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(curlService, timeout, interval).Should(Succeed())

			By("validating that the workspace virtual service was created")
			var workspaceVirtualServiceName string
			verifyWorkspaceVirtualService := func(g Gomega) {
				cmd := exec.Command("kubectl", "get", "virtualservices",
					"-l", fmt.Sprintf("workspaces.kubeflow.org/workspace-name=%s", workspaceName),
					"-n", workspaceNamespace,
					"-o", "go-template={{ range .items }}"+
						"{{ if not .metadata.deletionTimestamp }}"+
						"{{ .metadata.name }}"+
						"{{ \"\\n\" }}{{ end }}{{ end }}",
				)
				vsOutput, err := utils.Run(cmd)
				g.Expect(err).NotTo(HaveOccurred())

				// Ensure only 1 virtual service is found
				vsNames := utils.GetNonEmptyLines(vsOutput)
				g.Expect(vsNames).To(HaveLen(1), "expected 1 virtual service found")
				workspaceVirtualServiceName = vsNames[0]
				g.Expect(workspaceVirtualServiceName).To(ContainSubstring(fmt.Sprintf("ws-%s", workspaceName)))
			}
			Eventually(verifyWorkspaceVirtualService, timeout, interval).Should(Succeed())

			By("validating that the StatefulSet carries the statefulSetMetadata from the WorkspaceKind")
			// the sample WorkspaceKind sets spec.podTemplate.statefulSetMetadata, which the controller
			// applies to the generated StatefulSet's own metadata (alongside the workspace-name label)
			verifyStatefulSetMetadata := func(g Gomega) {
				stsSelector := fmt.Sprintf("workspaces.kubeflow.org/workspace-name=%s", workspaceName)

				cmd := exec.Command("kubectl", "get", "statefulsets",
					"-l", stsSelector,
					"-n", workspaceNamespace,
					"-o", "yaml",
				)
				var stsList appsv1.StatefulSetList
				err := utils.RunYAML(cmd, &stsList)
				g.Expect(err).NotTo(HaveOccurred())
				g.Expect(stsList.Items).To(HaveLen(1), "expected 1 StatefulSet")

				sts := stsList.Items[0]
				g.Expect(sts.Labels[stsMetadataLabelKey]).To(
					Equal(stsMetadataLabelValue),
					"expected statefulSetMetadata label on the StatefulSet",
				)
				g.Expect(sts.Annotations[stsMetadataAnnotationKey]).To(
					Equal(stsMetadataAnnotationValue),
					"expected statefulSetMetadata annotation on the StatefulSet",
				)
			}
			Eventually(verifyStatefulSetMetadata, timeout, interval).Should(Succeed())

			By("ensuring invalid statefulSetMetadata labels are rejected by the WorkspaceKind webhook")
			// the webhook validates statefulSetMetadata labels and annotations (like podMetadata),
			// so an invalid label key must be rejected before the controller can act on it
			rejectInvalidStatefulSetMetadataLabel := func(g Gomega) {
				invalidKey := "!bad-key!"
				labelsPath := "/spec/podTemplate/statefulSetMetadata/labels"
				patch := fmt.Sprintf(
					`[{"op": "replace", "path": %q, "value": {%q: "value"}}]`,
					labelsPath, invalidKey,
				)
				cmd := exec.Command("kubectl", "patch", "workspacekind", workspaceKindName,
					"--type=json",
					"-p", patch,
				)
				output, err := utils.Run(cmd)
				g.Expect(err).To(HaveOccurred(), "expected the webhook to reject the invalid statefulSetMetadata label")
				g.Expect(output).To(ContainSubstring("spec.podTemplate.statefulSetMetadata.labels"),
					"expected the rejection to point at spec.podTemplate.statefulSetMetadata.labels")
				g.Expect(output).To(ContainSubstring(invalidKey),
					"expected the rejection to mention the invalid label key")
			}
			Eventually(rejectInvalidStatefulSetMetadataLabel, timeout, interval).Should(Succeed())

			By("validating that the ServiceAccount carries the serviceAccount.metadata from the WorkspaceKind")
			// the sample WorkspaceKind sets spec.podTemplate.serviceAccount.metadata, which the controller
			// merges onto the generated ServiceAccount's own metadata (alongside the workspace-name label)
			verifyServiceAccountMetadata := func(g Gomega) {
				saSelector := fmt.Sprintf("workspaces.kubeflow.org/workspace-name=%s", workspaceName)

				cmd := exec.Command("kubectl", "get", "serviceaccounts",
					"-l", saSelector,
					"-n", workspaceNamespace,
					"-o", fmt.Sprintf("jsonpath={.items[0].metadata.labels['%s']}", saMetadataLabelKey),
				)
				labelValue, err := utils.Run(cmd)
				g.Expect(err).NotTo(HaveOccurred())
				g.Expect(labelValue).To(Equal(saMetadataLabelValue), "expected serviceAccount.metadata label on the ServiceAccount")

				cmd = exec.Command("kubectl", "get", "serviceaccounts",
					"-l", saSelector,
					"-n", workspaceNamespace,
					"-o", fmt.Sprintf("jsonpath={.items[0].metadata.annotations['%s']}", saMetadataAnnotationKey),
				)
				annotationValue, err := utils.Run(cmd)
				g.Expect(err).NotTo(HaveOccurred())
				g.Expect(annotationValue).To(
					Equal(saMetadataAnnotationValue),
					"expected serviceAccount.metadata annotation on the ServiceAccount",
				)
			}
			Eventually(verifyServiceAccountMetadata, timeout, interval).Should(Succeed())

			By("ensuring invalid serviceAccount.metadata labels are rejected by the WorkspaceKind webhook")
			rejectInvalidServiceAccountMetadataLabel := func(g Gomega) {
				invalidKey := "!bad-key!"
				labelsPath := "/spec/podTemplate/serviceAccount/metadata/labels"
				patch := fmt.Sprintf(
					`[{"op": "replace", "path": %q, "value": {%q: "value"}}]`,
					labelsPath, invalidKey,
				)
				cmd := exec.Command("kubectl", "patch", "workspacekind", workspaceKindName,
					"--type=json",
					"-p", patch,
				)
				output, err := utils.Run(cmd)
				g.Expect(err).To(HaveOccurred(), "expected the webhook to reject the invalid serviceAccount.metadata label")
				g.Expect(output).To(ContainSubstring("spec.podTemplate.serviceAccount.metadata.labels"),
					"expected the rejection to point at spec.podTemplate.serviceAccount.metadata.labels")
				g.Expect(output).To(ContainSubstring(invalidKey),
					"expected the rejection to mention the invalid label key")
			}
			Eventually(rejectInvalidServiceAccountMetadataLabel, timeout, interval).Should(Succeed())

			By("ensuring in-use imageConfig values cannot be removed from WorkspaceKind")
			removeInUseImageConfig := func() error {
				cmd := exec.Command("kubectl", "patch", "workspacekind", workspaceKindName,
					"--type=json", "-p", `[{"op": "remove", "path": "/spec/podTemplate/options/imageConfig/values/1"}]`)
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(removeInUseImageConfig, timeout, interval).ShouldNot(Succeed())

			By("ensuring unused imageConfig values can be removed from WorkspaceKind")
			removeUnusedImageConfig := func() error {
				cmd := exec.Command("kubectl", "patch", "workspacekind", workspaceKindName,
					"--type=json", "-p", `[{"op": "remove", "path": "/spec/podTemplate/options/imageConfig/values/0"}]`)
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(removeUnusedImageConfig, timeout, interval).Should(Succeed())

			By("ensuring in-use podConfig values cannot be removed from WorkspaceKind")
			removeInUsePodConfig := func() error {
				cmd := exec.Command("kubectl", "patch", "workspacekind", workspaceKindName,
					"--type=json", "-p", `[{"op": "remove", "path": "/spec/podTemplate/options/podConfig/values/0"}]`)
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(removeInUsePodConfig, timeout, interval).ShouldNot(Succeed())

			By("ensuring unused podConfig values can be removed from WorkspaceKind")
			removeUnusedPodConfig := func() error {
				cmd := exec.Command("kubectl", "patch", "workspacekind", workspaceKindName,
					"--type=json", "-p", `[{"op": "remove", "path": "/spec/podTemplate/options/podConfig/values/1"}]`)
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(removeUnusedPodConfig, timeout, interval).Should(Succeed())

			By("failing to delete an in-use WorkspaceKind")
			deleteInUseWorkspaceKind := func() error {
				cmd := exec.Command("kubectl", "delete", "workspacekind", workspaceKindName)
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(deleteInUseWorkspaceKind, timeout, interval).ShouldNot(Succeed())

			By("deleting a Workspace")
			deleteWorkspace := func() error {
				cmd := exec.Command("kubectl", "delete", "workspace", workspaceName, "-n", workspaceNamespace)
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(deleteWorkspace, timeout, interval).Should(Succeed())

			By("deleting an unused WorkspaceKind")
			deleteWorkspaceKind := func() error {
				cmd := exec.Command("kubectl", "delete", "workspacekind", workspaceKindName)
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(deleteWorkspaceKind, timeout, interval).Should(Succeed())
		})

		It("should re-adopt existing owned resources across CRD version skew", func() {

			By("creating an instance of WorkspaceKind")
			createWorkspaceKindSample := func() error {
				cmd := exec.Command("kubectl", "apply",
					"-f", filepath.Join(projectDir, "manifests/kustomize/samples/jupyterlab_v1beta1_workspacekind.yaml"),
				)
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(createWorkspaceKindSample, timeout, interval).Should(Succeed())

			By("creating an instance of Workspace")
			createWorkspaceSample := func() error {
				cmd := exec.Command("kubectl", "apply",
					"-f", filepath.Join(projectDir, "manifests/kustomize/samples/jupyterlab_v1beta1_workspace.yaml"),
					"-n", workspaceNamespace,
				)
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(createWorkspaceSample, timeout, interval).Should(Succeed())

			By("waiting for the workspace to reach 'Running' state and recording its UID")
			var currentWorkspaceUID string
			verifyRunning := func(g Gomega) error {
				cmd := exec.Command("kubectl", "get", "workspaces",
					workspaceName,
					"-n", workspaceNamespace,
					"-o", "jsonpath={.status.state}",
				)
				statusState, err := utils.Run(cmd)
				g.Expect(err).NotTo(HaveOccurred())
				if statusState != string(kubefloworgv1beta1.WorkspaceStateRunning) {
					return fmt.Errorf("workspace not running yet, state: %s", statusState)
				}
				cmd = exec.Command("kubectl", "get", "workspaces",
					workspaceName,
					"-n", workspaceNamespace,
					"-o", "jsonpath={.metadata.uid}",
				)
				uidOutput, err := utils.Run(cmd)
				g.Expect(err).NotTo(HaveOccurred())
				currentWorkspaceUID = strings.TrimSpace(uidOutput)
				return nil
			}
			Eventually(verifyRunning, timeout, interval).Should(Succeed())
			Expect(currentWorkspaceUID).NotTo(BeEmpty())

			By("recording the existing StatefulSet and Service names")
			var statefulSetName, serviceName string
			stsSelector := fmt.Sprintf("workspaces.kubeflow.org/workspace-name=%s", workspaceName)
			cmd := exec.Command("kubectl", "get", "statefulsets",
				"-l", stsSelector,
				"-n", workspaceNamespace,
				"-o", "jsonpath={.items[0].metadata.name}",
			)
			stsOutput, err := utils.Run(cmd)
			Expect(err).NotTo(HaveOccurred())
			statefulSetName = strings.TrimSpace(stsOutput)
			Expect(statefulSetName).NotTo(BeEmpty())

			cmd = exec.Command("kubectl", "get", "services",
				"-l", stsSelector,
				"-n", workspaceNamespace,
				"-o", "jsonpath={.items[0].metadata.name}",
			)
			svcOutput, err := utils.Run(cmd)
			Expect(err).NotTo(HaveOccurred())
			serviceName = strings.TrimSpace(svcOutput)
			Expect(serviceName).NotTo(BeEmpty())

			By("simulating an older API version controller reference on the StatefulSet and Service")
			// NOTE: We simulate version skew (e.g. CRD promotion from v1alpha1 to v1beta1) where
			//       existing resources retain an older APIVersion in their ownerReferences.
			//       The owner index matches by API group and ReplaceWorkspaceAsController updates
			//       the controller reference to the current APIVersion.
			patchOlderAPIVersion := func() error {
				ownerRefPatch := fmt.Sprintf(
					`{"metadata":{"ownerReferences":[`+
						`{"apiVersion":"kubeflow.org/v1alpha1","kind":"Workspace",`+
						`"name":%q,"uid":%q,"controller":true,"blockOwnerDeletion":true}`+
						`]}}`,
					workspaceName, currentWorkspaceUID,
				)
				cmd := exec.Command("kubectl", "patch", "statefulset", statefulSetName,
					"-n", workspaceNamespace, "--type=merge", "-p", ownerRefPatch)
				if _, err := utils.Run(cmd); err != nil {
					return err
				}
				cmd = exec.Command("kubectl", "patch", "service", serviceName,
					"-n", workspaceNamespace, "--type=merge", "-p", ownerRefPatch)
				_, err := utils.Run(cmd)
				return err
			}
			Expect(patchOlderAPIVersion()).To(Succeed())

			By("triggering a reconcile of the Workspace")
			triggerReconcile := func() error {
				cmd := exec.Command("kubectl", "annotate", "workspace", workspaceName,
					"-n", workspaceNamespace,
					fmt.Sprintf("test.reconcile=%d", time.Now().UnixNano()),
					"--overwrite",
				)
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(triggerReconcile, timeout, interval).Should(Succeed())

			By("validating that the StatefulSet controller reference is updated to current APIVersion")
			verifyStsReAdopted := func(g Gomega) {
				cmd := exec.Command("kubectl", "get", "statefulset", statefulSetName,
					"-n", workspaceNamespace,
					"-o", "jsonpath={.metadata.ownerReferences[?(@.controller==true)].apiVersion}",
				)
				ctrlAPIVersion, err := utils.Run(cmd)
				g.Expect(err).NotTo(HaveOccurred())
				g.Expect(strings.TrimSpace(ctrlAPIVersion)).To(Equal(kubefloworgv1beta1.GroupVersion.String()))
			}
			Eventually(verifyStsReAdopted, timeout, interval).Should(Succeed())

			By("validating that the Service controller reference is updated to current APIVersion")
			verifySvcReAdopted := func(g Gomega) {
				cmd := exec.Command("kubectl", "get", "service", serviceName,
					"-n", workspaceNamespace,
					"-o", "jsonpath={.metadata.ownerReferences[?(@.controller==true)].apiVersion}",
				)
				ctrlAPIVersion, err := utils.Run(cmd)
				g.Expect(err).NotTo(HaveOccurred())
				g.Expect(strings.TrimSpace(ctrlAPIVersion)).To(Equal(kubefloworgv1beta1.GroupVersion.String()))
			}
			Eventually(verifySvcReAdopted, timeout, interval).Should(Succeed())

			By("validating that the Workspace remains in 'Running' state")
			Eventually(verifyRunning, timeout, interval).Should(Succeed())

			By("deleting the Workspace (cascading delete cleans up owned resources)")
			deleteWorkspace := func() error {
				cmd := exec.Command("kubectl", "delete", "workspace", workspaceName,
					"-n", workspaceNamespace, "--ignore-not-found=true")
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(deleteWorkspace, timeout, interval).Should(Succeed())

			By("verifying that the StatefulSet and Service are deleted as a result of the Workspace deletion")
			verifyOwnedResourcesDeleted := func(g Gomega) {
				cmd := exec.Command("kubectl", "get", "statefulset", statefulSetName, "-n", workspaceNamespace)
				output, err := utils.Run(cmd)
				g.Expect(err).To(HaveOccurred(), "expected StatefulSet to be deleted")
				g.Expect(output).To(ContainSubstring("not found"))

				cmd = exec.Command("kubectl", "get", "service", serviceName, "-n", workspaceNamespace)
				output, err = utils.Run(cmd)
				g.Expect(err).To(HaveOccurred(), "expected Service to be deleted")
				g.Expect(output).To(ContainSubstring("not found"))
			}
			Eventually(verifyOwnedResourcesDeleted, timeout, interval).Should(Succeed())

			By("deleting the WorkspaceKind")
			deleteWorkspaceKind := func() error {
				cmd := exec.Command("kubectl", "delete", "workspacekind", workspaceKindName,
					"--ignore-not-found=true")
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(deleteWorkspaceKind, timeout, interval).Should(Succeed())
		})

		It("should reconcile StatefulSet via SSA without spurious updates or clobbering third-party fields", func() {
			DeferCleanup(func() {
				cmd := exec.Command("kubectl", "delete", "workspace", workspaceName,
					"-n", workspaceNamespace, "--ignore-not-found=true")
				_, _ = utils.Run(cmd)

				cmd = exec.Command("kubectl", "delete", "workspacekind", workspaceKindName,
					"--ignore-not-found=true")
				_, _ = utils.Run(cmd)
			})

			By("creating an instance of WorkspaceKind")
			createWorkspaceKindSample := func() error {
				cmd := exec.Command("kubectl", "apply",
					"-f", filepath.Join(projectDir, "manifests/kustomize/samples/jupyterlab_v1beta1_workspacekind.yaml"),
				)
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(createWorkspaceKindSample, timeout, interval).Should(Succeed())

			By("creating an instance of Workspace")
			createWorkspaceSample := func() error {
				cmd := exec.Command("kubectl", "apply",
					"-f", filepath.Join(projectDir, "manifests/kustomize/samples/jupyterlab_v1beta1_workspace.yaml"),
					"-n", workspaceNamespace,
				)
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(createWorkspaceSample, timeout, interval).Should(Succeed())

			By("waiting for the Workspace to reach 'Running' state")
			verifyRunning := func(g Gomega) {
				cmd := exec.Command("kubectl", "get", "workspaces",
					workspaceName,
					"-n", workspaceNamespace,
					"-o", "jsonpath={.status.state}",
				)
				statusState, err := utils.Run(cmd)
				g.Expect(err).NotTo(HaveOccurred())
				g.Expect(strings.TrimSpace(statusState)).To(Equal(string(kubefloworgv1beta1.WorkspaceStateRunning)))
			}
			Eventually(verifyRunning, timeout, interval).Should(Succeed())

			By("recording the StatefulSet name, generation, resourceVersion, and Pod UID")
			stsSelector := fmt.Sprintf("workspaces.kubeflow.org/workspace-name=%s", workspaceName)
			cmd := exec.Command("kubectl", "get", "statefulsets",
				"-l", stsSelector,
				"-n", workspaceNamespace,
				"-o", "jsonpath={.items[0].metadata.name}",
			)
			stsOutput, err := utils.Run(cmd)
			Expect(err).NotTo(HaveOccurred())
			statefulSetName := strings.TrimSpace(stsOutput)
			Expect(statefulSetName).NotTo(BeEmpty())

			getStsField := func(jsonpath string) (string, error) {
				cmd := exec.Command("kubectl", "get", "statefulset", statefulSetName,
					"-n", workspaceNamespace,
					"-o", fmt.Sprintf("jsonpath=%s", jsonpath),
				)
				out, err := utils.Run(cmd)
				return strings.TrimSpace(out), err
			}

			initialGen, err := getStsField("{.metadata.generation}")
			Expect(err).NotTo(HaveOccurred())
			initialRV, err := getStsField("{.metadata.resourceVersion}")
			Expect(err).NotTo(HaveOccurred())

			podName := fmt.Sprintf("%s-0", statefulSetName)
			cmd = exec.Command("kubectl", "get", "pod", podName,
				"-n", workspaceNamespace,
				"-o", "jsonpath={.metadata.uid}",
			)
			initialPodUID, err := utils.Run(cmd)
			Expect(err).NotTo(HaveOccurred())
			initialPodUID = strings.TrimSpace(initialPodUID)
			Expect(initialPodUID).NotTo(BeEmpty())

			triggerReconcile := func() error {
				cmd := exec.Command("kubectl", "annotate", "workspace", workspaceName,
					"-n", workspaceNamespace,
					fmt.Sprintf("test.ssa.reconcile=%d", time.Now().UnixNano()),
					"--overwrite",
				)
				_, err := utils.Run(cmd)
				return err
			}

			By("triggering a no-op reconcile and verifying StatefulSet generation, resourceVersion, and Pod UID do not change")
			Eventually(triggerReconcile, timeout, interval).Should(Succeed())
			Consistently(func(g Gomega) {
				gen, err := getStsField("{.metadata.generation}")
				g.Expect(err).NotTo(HaveOccurred())
				g.Expect(gen).To(Equal(initialGen))

				rv, err := getStsField("{.metadata.resourceVersion}")
				g.Expect(err).NotTo(HaveOccurred())
				g.Expect(rv).To(Equal(initialRV))

				cmd := exec.Command("kubectl", "get", "pod", podName,
					"-n", workspaceNamespace,
					"-o", "jsonpath={.metadata.uid}",
				)
				podUID, err := utils.Run(cmd)
				g.Expect(err).NotTo(HaveOccurred())
				g.Expect(strings.TrimSpace(podUID)).To(Equal(initialPodUID))
			}, duration, interval).Should(Succeed())

			By("simulating a third-party/webhook field manager injecting metadata, a sidecar container, and a volume")
			thirdPartyManifest := fmt.Sprintf(`apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: %s
  namespace: %s
spec:
  template:
    metadata:
      annotations:
        third-party.io/injected: "true"
      labels:
        third-party.io/managed: "yes"
    spec:
      containers:
        - name: injected-sidecar
          image: %s
          command: ["sleep", "infinity"]
      volumes:
        - name: injected-volume
          emptyDir: {}
`, statefulSetName, workspaceNamespace, curlImage)

			cmd = exec.Command("kubectl", "apply", "--server-side",
				"--field-manager=third-party-webhook",
				"-f", "-",
			)
			cmd.Stdin = strings.NewReader(thirdPartyManifest)
			_, err = utils.Run(cmd)
			Expect(err).NotTo(HaveOccurred())

			By("waiting for StatefulSet status to settle after third-party injection")
			var genAfterInject string
			Eventually(func(g Gomega) {
				gen, err := getStsField("{.metadata.generation}")
				g.Expect(err).NotTo(HaveOccurred())
				obsGen, err := getStsField("{.status.observedGeneration}")
				g.Expect(err).NotTo(HaveOccurred())
				g.Expect(obsGen).To(Equal(gen))
				genAfterInject = gen
			}, timeout, interval).Should(Succeed())

			By("triggering a no-op reconcile and verifying third-party fields are preserved without spurious updates")
			Eventually(triggerReconcile, timeout, interval).Should(Succeed())
			Consistently(func(g Gomega) {
				gen, err := getStsField("{.metadata.generation}")
				g.Expect(err).NotTo(HaveOccurred())
				g.Expect(gen).To(Equal(genAfterInject))

				ann, err := getStsField(`{.spec.template.metadata.annotations.third-party\.io/injected}`)
				g.Expect(err).NotTo(HaveOccurred())
				g.Expect(ann).To(Equal("true"))

				lbl, err := getStsField(`{.spec.template.metadata.labels.third-party\.io/managed}`)
				g.Expect(err).NotTo(HaveOccurred())
				g.Expect(lbl).To(Equal("yes"))

				containers, err := getStsField("{.spec.template.spec.containers[*].name}")
				g.Expect(err).NotTo(HaveOccurred())
				g.Expect(strings.Fields(containers)).To(ContainElements("main", "injected-sidecar"))

				volumes, err := getStsField("{.spec.template.spec.volumes[*].name}")
				g.Expect(err).NotTo(HaveOccurred())
				g.Expect(strings.Fields(volumes)).To(ContainElement("injected-volume"))
			}, duration, interval).Should(Succeed())

			By("updating Workspace podConfig to small_cpu and verifying third-party fields survive")
			cmd = exec.Command("kubectl", "patch", "workspace", workspaceName,
				"-n", workspaceNamespace,
				"--type=merge",
				"-p", `{"spec":{"podTemplate":{"options":{"podConfig":"small_cpu"}}}}`,
			)
			_, err = utils.Run(cmd)
			Expect(err).NotTo(HaveOccurred())

			Eventually(func(g Gomega) {
				cpuReq, err := getStsField(`{.spec.template.spec.containers[?(@.name=="main")].resources.requests.cpu}`)
				g.Expect(err).NotTo(HaveOccurred())
				g.Expect(cpuReq).To(Equal("1"))

				ann, err := getStsField(`{.spec.template.metadata.annotations.third-party\.io/injected}`)
				g.Expect(err).NotTo(HaveOccurred())
				g.Expect(ann).To(Equal("true"))

				lbl, err := getStsField(`{.spec.template.metadata.labels.third-party\.io/managed}`)
				g.Expect(err).NotTo(HaveOccurred())
				g.Expect(lbl).To(Equal("yes"))

				containers, err := getStsField("{.spec.template.spec.containers[*].name}")
				g.Expect(err).NotTo(HaveOccurred())
				g.Expect(strings.Fields(containers)).To(ContainElements("main", "injected-sidecar"))

				volumes, err := getStsField("{.spec.template.spec.volumes[*].name}")
				g.Expect(err).NotTo(HaveOccurred())
				g.Expect(strings.Fields(volumes)).To(ContainElement("injected-volume"))
			}, timeout, interval).Should(Succeed())

			By("waiting for StatefulSet status to settle after podConfig update and verifying no subsequent spurious updates")
			var genAfterUpdate string
			Eventually(func(g Gomega) {
				gen, err := getStsField("{.metadata.generation}")
				g.Expect(err).NotTo(HaveOccurred())
				obsGen, err := getStsField("{.status.observedGeneration}")
				g.Expect(err).NotTo(HaveOccurred())
				g.Expect(obsGen).To(Equal(gen))
				genAfterUpdate = gen
			}, timeout, interval).Should(Succeed())

			Eventually(triggerReconcile, timeout, interval).Should(Succeed())
			Consistently(func(g Gomega) {
				gen, err := getStsField("{.metadata.generation}")
				g.Expect(err).NotTo(HaveOccurred())
				g.Expect(gen).To(Equal(genAfterUpdate))
			}, duration, interval).Should(Succeed())
		})
	})

	Context("Activity Rules", func() {

		AfterAll(func() {
			By("deleting the activity Workspace")
			cmd := exec.Command("kubectl", "delete", "workspace", activityWorkspaceName,
				"-n", workspaceNamespace, "--ignore-not-found=true", "--wait",
				fmt.Sprintf("--timeout=%s", timeout),
			)
			_, _ = utils.Run(cmd)

			By("deleting the activity WorkspaceKind")
			cmd = exec.Command("kubectl", "delete", "workspacekind", activityWorkspaceKindName,
				"--ignore-not-found=true",
			)
			_, _ = utils.Run(cmd)

			By("deleting the exemption Workspace")
			cmd = exec.Command("kubectl", "delete", "workspace", exemptionWorkspaceName,
				"-n", workspaceNamespace, "--ignore-not-found=true", "--wait",
				fmt.Sprintf("--timeout=%s", timeout),
			)
			_, _ = utils.Run(cmd)

			By("deleting the exemption WorkspaceKind")
			cmd = exec.Command("kubectl", "delete", "workspacekind", exemptionWorkspaceKindName,
				"--ignore-not-found=true",
			)
			_, _ = utils.Run(cmd)

			By("deleting the failing probe Workspace")
			cmd = exec.Command("kubectl", "delete", "workspace", failingProbeWorkspaceName,
				"-n", workspaceNamespace, "--ignore-not-found=true", "--wait",
				fmt.Sprintf("--timeout=%s", timeout),
			)
			_, _ = utils.Run(cmd)

			By("deleting the failing probe WorkspaceKind")
			cmd = exec.Command("kubectl", "delete", "workspacekind", failingProbeWorkspaceKindName,
				"--ignore-not-found=true",
			)
			_, _ = utils.Run(cmd)

			By("deleting the stale activity Workspace")
			cmd = exec.Command("kubectl", "delete", "workspace", staleWorkspaceName,
				"-n", workspaceNamespace, "--ignore-not-found=true", "--wait",
				fmt.Sprintf("--timeout=%s", timeout),
			)
			_, _ = utils.Run(cmd)

			By("deleting the stale activity WorkspaceKind")
			cmd = exec.Command("kubectl", "delete", "workspacekind", staleWorkspaceKindName,
				"--ignore-not-found=true",
			)
			_, _ = utils.Run(cmd)

			By("deleting the has_activity: false Workspace")
			cmd = exec.Command("kubectl", "delete", "workspace", hasActivityFalseWorkspaceName,
				"-n", workspaceNamespace, "--ignore-not-found=true", "--wait",
				fmt.Sprintf("--timeout=%s", timeout),
			)
			_, _ = utils.Run(cmd)

			By("deleting the has_activity: false WorkspaceKind")
			cmd = exec.Command("kubectl", "delete", "workspacekind", hasActivityFalseWorkspaceKindName,
				"--ignore-not-found=true",
			)
			_, _ = utils.Run(cmd)
		})

		It("should automatically pause an inactive Workspace", func() {

			By("creating an activity-rules-enabled WorkspaceKind (podExec probe reporting inactivity)")
			// derive a dedicated WorkspaceKind from the sample so we get valid imageConfig/podConfig/ports,
			// then override its name so it does not clash with the sample used by the Operator context
			activityWorkspaceKindYAML, err := utils.RenderActivityWorkspaceKind(
				filepath.Join(projectDir, "manifests/kustomize/samples/jupyterlab_v1beta1_workspacekind.yaml"),
				activityWorkspaceKindName,
			)
			Expect(err).NotTo(HaveOccurred())

			applyActivityWorkspaceKind := func() error {
				cmd := exec.Command("kubectl", "apply", "-f", "-")
				cmd.Stdin = strings.NewReader(activityWorkspaceKindYAML)
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(applyActivityWorkspaceKind, timeout, interval).Should(Succeed())

			By("overriding the activityProbe with a fast podExec probe reporting inactivity")
			// - minProbeIntervalSeconds/probeIntervalSeconds are set low so the probe runs quickly
			// - the podExec script reports an old last_activity, making the
			//   Workspace eligible for pause as soon as the first probe succeeds
			// NOTE: the script JSON is escaped twice: once for the shell/JSON output, once for the patch body
			const inactiveProbeScript = `#!/usr/bin/env bash\n` +
				`echo '{\"last_activity\": \"2000-01-01T00:00:00Z\"}' > \"$OUTPUT_JSON_PATH\"\nexit 0\n`
			probePatch := `[` +
				`{"op":"replace","path":"/spec/podTemplate/activityProbe","value":{` +
				`"minProbeIntervalSeconds":1,` +
				`"probeIntervalSeconds":10,` +
				`"podExec":{"timeoutSeconds":30,"script":"` + inactiveProbeScript + `"}` +
				`}}]`
			patchProbe := func() error {
				cmd := exec.Command("kubectl", "patch", "workspacekind", activityWorkspaceKindName,
					"--type=json", "-p", probePatch)
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(patchProbe, timeout, interval).Should(Succeed())

			By("overriding the activityRules with a single fast catch-all pause rule")
			// - secondsSinceActive=16 is the minimum allowed by the CRD validation
			// - minRunningSeconds=60 ensures the Workspace stays Running long enough for the
			//   test to observe its Running state and status before pausing triggers
			// - an empty match list makes this a catch-all rule that applies to all Workspaces
			rulesPatch := `[` +
				`{"op":"replace","path":"/spec/activityRules","value":[` +
				`{"config":{"secondsSinceActive":16,"minRunningSeconds":60},"match":[],"effect":{"pauseWorkspace":true}}` +
				`]}]`
			patchRules := func() error {
				cmd := exec.Command("kubectl", "patch", "workspacekind", activityWorkspaceKindName,
					"--type=json", "-p", rulesPatch)
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(patchRules, timeout, interval).Should(Succeed())

			By("creating a Workspace of the activity WorkspaceKind")
			activityWorkspaceYAML, err := utils.RenderActivityWorkspace(
				filepath.Join(projectDir, "manifests/kustomize/samples/jupyterlab_v1beta1_workspace.yaml"),
				activityWorkspaceName,
				activityWorkspaceKindName,
			)
			Expect(err).NotTo(HaveOccurred())

			applyActivityWorkspace := func() error {
				cmd := exec.Command("kubectl", "apply", "-n", workspaceNamespace, "-f", "-")
				cmd.Stdin = strings.NewReader(activityWorkspaceYAML)
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(applyActivityWorkspace, timeout, interval).Should(Succeed())

			By("waiting for the activity Workspace to reach 'Running' state")
			verifyRunning := func(g Gomega) error {
				statusState, err := utils.GetWorkspaceJSONPath(activityWorkspaceName, workspaceNamespace, "{.status.state}")
				g.Expect(err).NotTo(HaveOccurred())
				if statusState != string(kubefloworgv1beta1.WorkspaceStateRunning) {
					return fmt.Errorf("workspace not running yet, current state: %q", statusState)
				}
				return nil
			}
			Eventually(verifyRunning, timeout, interval).Should(Succeed())

			By("validating that the activity probe runs successfully and updates status")
			const (
				probeResultPath    = "{.status.activity.lastProbe.result}"
				probeMessagePath   = "{.status.activity.lastProbe.message}"
				probeStartTimePath = "{.status.activity.lastProbe.startTime}"
				eligiblePath       = "{.status.activity.rules.pauseWorkspace.eligibleAfter}"
			)
			verifyProbeRan := func(g Gomega) error {
				probeResult, err := utils.GetWorkspaceJSONPath(activityWorkspaceName, workspaceNamespace, probeResultPath)
				g.Expect(err).NotTo(HaveOccurred())
				if probeResult != string(kubefloworgv1beta1.WorkspaceProbeResultSuccess) {
					// surface the probe message to aid debugging
					msg, _ := utils.GetWorkspaceJSONPath(activityWorkspaceName, workspaceNamespace, probeMessagePath)
					return fmt.Errorf("probe result is %q (not Success), message: %q", probeResult, msg)
				}
				return nil
			}
			Eventually(verifyProbeRan, activityTimeout, interval).Should(Succeed())

			By("verifying that the activity probe does not re-fire too frequently before probeIntervalSeconds")
			initialProbeStartTime, err := utils.GetWorkspaceJSONPath(
				activityWorkspaceName, workspaceNamespace, probeStartTimePath)
			Expect(err).NotTo(HaveOccurred())
			Expect(initialProbeStartTime).NotTo(BeEmpty())

			// probeIntervalSeconds is set to 10s for this test. We verify for 5s (shorter than probeIntervalSeconds)
			// that the probe startTime remains unchanged, confirming no overly frequent re-probing occurs.
			verifyNoFrequentProbing := func(g Gomega) {
				currentProbeStartTime, err := utils.GetWorkspaceJSONPath(
					activityWorkspaceName, workspaceNamespace, probeStartTimePath)
				g.Expect(err).NotTo(HaveOccurred())
				g.Expect(currentProbeStartTime).To(
					Equal(initialProbeStartTime), "probe re-fired earlier than probeIntervalSeconds!")
			}
			Consistently(verifyNoFrequentProbing, 5*time.Second, interval).Should(Succeed())

			By("validating that the eligibleAfter time is populated")
			verifyEligibleAfter := func(g Gomega) error {
				eligibleAfter, err := utils.GetWorkspaceJSONPath(activityWorkspaceName, workspaceNamespace, eligiblePath)
				g.Expect(err).NotTo(HaveOccurred())
				if eligibleAfter == "" || eligibleAfter == "0" {
					return fmt.Errorf("eligibleAfter not populated yet, got: %q", eligibleAfter)
				}
				return nil
			}
			Eventually(verifyEligibleAfter, activityTimeout, interval).Should(Succeed())

			By("validating that the Workspace is automatically paused due to inactivity")
			verifyPaused := func(g Gomega) error {
				paused, err := utils.GetWorkspaceJSONPath(activityWorkspaceName, workspaceNamespace, "{.spec.paused}")
				g.Expect(err).NotTo(HaveOccurred())
				if paused != "true" {
					return fmt.Errorf("workspace not paused yet, spec.paused=%q", paused)
				}
				return nil
			}
			Eventually(verifyPaused, activityTimeout, interval).Should(Succeed())

			By("validating that the Workspace reaches the 'Paused' state")
			verifyPausedState := func(g Gomega) error {
				statusState, err := utils.GetWorkspaceJSONPath(activityWorkspaceName, workspaceNamespace, "{.status.state}")
				g.Expect(err).NotTo(HaveOccurred())
				if statusState != string(kubefloworgv1beta1.WorkspaceStatePaused) {
					return fmt.Errorf("workspace not in Paused state yet, current state: %q", statusState)
				}
				return nil
			}
			Eventually(verifyPausedState, activityTimeout, interval).Should(Succeed())

			By("unpausing/restarting the paused Workspace")
			unpauseWorkspace := func() error {
				cmd := exec.Command("kubectl", "patch", "workspace", activityWorkspaceName,
					"-n", workspaceNamespace, "--type=merge", "-p", `{"spec":{"paused":false}}`)
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(unpauseWorkspace, timeout, interval).Should(Succeed())

			By("waiting for the restarted Workspace to reach 'Running' state again")
			Eventually(verifyRunning, timeout, interval).Should(Succeed())

			By("verifying that the restarted Workspace stays Running and is not immediately paused")
			verifyStaysRunning := func(g Gomega) error {
				paused, err := utils.GetWorkspaceJSONPath(activityWorkspaceName, workspaceNamespace, "{.spec.paused}")
				g.Expect(err).NotTo(HaveOccurred())
				if paused == "true" {
					return fmt.Errorf("workspace was immediately paused after restart")
				}
				statusState, err := utils.GetWorkspaceJSONPath(activityWorkspaceName, workspaceNamespace, "{.status.state}")
				g.Expect(err).NotTo(HaveOccurred())
				if statusState != string(kubefloworgv1beta1.WorkspaceStateRunning) {
					return fmt.Errorf("workspace state is %q, expected Running", statusState)
				}
				return nil
			}
			Consistently(verifyStaysRunning, 10*time.Second, interval).Should(Succeed())
		})

		It("should NOT pause a Workspace that matches an exemption rule (pauseWorkspace: false)", func() {

			By("creating an activity-rules-enabled WorkspaceKind with an exemption rule matching namespace labels")
			// derive a dedicated WorkspaceKind from the sample
			exemptionWorkspaceKindYAML, err := utils.RenderActivityWorkspaceKind(
				filepath.Join(projectDir, "manifests/kustomize/samples/jupyterlab_v1beta1_workspacekind.yaml"),
				exemptionWorkspaceKindName,
			)
			Expect(err).NotTo(HaveOccurred())

			applyExemptionWorkspaceKind := func() error {
				cmd := exec.Command("kubectl", "apply", "-f", "-")
				cmd.Stdin = strings.NewReader(exemptionWorkspaceKindYAML)
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(applyExemptionWorkspaceKind, timeout, interval).Should(Succeed())

			By("overriding the activityProbe with a fast podExec probe reporting inactivity")
			const inactiveProbeScript = `#!/usr/bin/env bash\n` +
				`echo '{\"last_activity\": \"2000-01-01T00:00:00Z\"}' > \"$OUTPUT_JSON_PATH\"\nexit 0\n`
			probePatch := `[` +
				`{"op":"replace","path":"/spec/podTemplate/activityProbe","value":{` +
				`"minProbeIntervalSeconds":1,` +
				`"probeIntervalSeconds":10,` +
				`"podExec":{"timeoutSeconds":30,"script":"` + inactiveProbeScript + `"}` +
				`}}]`
			patchProbe := func() error {
				cmd := exec.Command("kubectl", "patch", "workspacekind", exemptionWorkspaceKindName,
					"--type=json", "-p", probePatch)
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(patchProbe, timeout, interval).Should(Succeed())

			By("overriding the activityRules with an exemption rule followed by a catch-all pause rule")
			// - first rule: matches namespace label "exempt: true" and has pauseWorkspace: false
			// - second rule: catch-all with pauseWorkspace: true
			rulesPatch := `[` +
				`{"op":"replace","path":"/spec/activityRules","value":[` +
				`{"config":{"secondsSinceActive":16},"match":[{"matchNamespace":` +
				`{"selector":{"matchLabels":{"exempt":"true"}}}}],"effect":{"pauseWorkspace":false}},` +
				`{"config":{"secondsSinceActive":16},"match":[],"effect":{"pauseWorkspace":true}}` +
				`]}]`
			patchRules := func() error {
				cmd := exec.Command("kubectl", "patch", "workspacekind", exemptionWorkspaceKindName,
					"--type=json", "-p", rulesPatch)
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(patchRules, timeout, interval).Should(Succeed())

			By("labeling the test namespace for exemption")
			labelNamespace := func() error {
				cmd := exec.Command("kubectl", "label", "ns", workspaceNamespace, "exempt=true", "--overwrite")
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(labelNamespace, timeout, interval).Should(Succeed())

			By("creating a Workspace of the exemption WorkspaceKind")
			exemptionWorkspaceYAML, err := utils.RenderActivityWorkspace(
				filepath.Join(projectDir, "manifests/kustomize/samples/jupyterlab_v1beta1_workspace.yaml"),
				exemptionWorkspaceName,
				exemptionWorkspaceKindName,
			)
			Expect(err).NotTo(HaveOccurred())

			applyExemptionWorkspace := func() error {
				cmd := exec.Command("kubectl", "apply", "-n", workspaceNamespace, "-f", "-")
				cmd.Stdin = strings.NewReader(exemptionWorkspaceYAML)
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(applyExemptionWorkspace, timeout, interval).Should(Succeed())

			By("waiting for the exemption Workspace to reach 'Running' state")
			verifyRunning := func(g Gomega) error {
				statusState, err := utils.GetWorkspaceJSONPath(exemptionWorkspaceName, workspaceNamespace, "{.status.state}")
				g.Expect(err).NotTo(HaveOccurred())
				if statusState != string(kubefloworgv1beta1.WorkspaceStateRunning) {
					return fmt.Errorf("workspace not running yet, current state: %q", statusState)
				}
				return nil
			}
			Eventually(verifyRunning, timeout, interval).Should(Succeed())

			By("validating that the activity probe runs successfully and updates status")
			verifyProbeRan := func(g Gomega) error {
				probeResult, err := utils.GetWorkspaceJSONPath(
					exemptionWorkspaceName, workspaceNamespace, "{.status.activity.lastProbe.result}")
				g.Expect(err).NotTo(HaveOccurred())
				if probeResult != string(kubefloworgv1beta1.WorkspaceProbeResultSuccess) {
					return fmt.Errorf("probe result is %q (not Success)", probeResult)
				}
				return nil
			}
			Eventually(verifyProbeRan, activityTimeout, interval).Should(Succeed())

			By("validating that the eligibleAfter time is NOT populated (showing the exemption rule matched and opted out)")
			verifyEligibleNotSet := func(g Gomega) error {
				eligibleAfter, err := utils.GetWorkspaceJSONPath(
					exemptionWorkspaceName, workspaceNamespace, "{.status.activity.rules.pauseWorkspace.eligibleAfter}")
				g.Expect(err).NotTo(HaveOccurred())
				if eligibleAfter != "" && eligibleAfter != "0" {
					return fmt.Errorf("eligibleAfter should not be populated for exempted workspace, got: %q", eligibleAfter)
				}
				return nil
			}
			Eventually(verifyEligibleNotSet, activityTimeout, interval).Should(Succeed())

			By("verifying that the Workspace is NOT paused even after its hypothetical eligibility time")
			// we use Consistently to ensure it stays unpaused for a short duration
			checkNotPaused := func(g Gomega) {
				paused, err := utils.GetWorkspaceJSONPath(exemptionWorkspaceName, workspaceNamespace, "{.spec.paused}")
				g.Expect(err).NotTo(HaveOccurred())
				g.Expect(paused).To(SatisfyAny(BeEmpty(), Equal("false")), "workspace should not be paused")
			}
			// Wait a bit first to ensure we are past the eligibility time (16s + buffers)
			time.Sleep(20 * time.Second)
			Consistently(checkNotPaused, 30*time.Second, 5*time.Second).Should(Succeed())

			By("cleaning up the exemption workspace labels")
			unlabelNamespace := func() error {
				cmd := exec.Command("kubectl", "label", "ns", workspaceNamespace, "exempt-")
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(unlabelNamespace, timeout, interval).Should(Succeed())
		})

		It("should NOT pause a Workspace when the activity probe fails", func() {

			By("creating a WorkspaceKind with a failing podExec activity probe")
			failingWorkspaceKindYAML, err := utils.RenderActivityWorkspaceKind(
				filepath.Join(projectDir, "manifests/kustomize/samples/jupyterlab_v1beta1_workspacekind.yaml"),
				failingProbeWorkspaceKindName,
			)
			Expect(err).NotTo(HaveOccurred())

			applyFailingWorkspaceKind := func() error {
				cmd := exec.Command("kubectl", "apply", "-f", "-")
				cmd.Stdin = strings.NewReader(failingWorkspaceKindYAML)
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(applyFailingWorkspaceKind, timeout, interval).Should(Succeed())

			By("overriding the activityProbe with a failing podExec probe")
			const failingProbeScript = `#!/usr/bin/env bash\nexit 1\n`
			probePatch := `[` +
				`{"op":"replace","path":"/spec/podTemplate/activityProbe","value":{` +
				`"minProbeIntervalSeconds":1,` +
				`"probeIntervalSeconds":10,` +
				`"podExec":{"timeoutSeconds":30,"script":"` + failingProbeScript + `"}` +
				`}}]`
			patchProbe := func() error {
				cmd := exec.Command("kubectl", "patch", "workspacekind", failingProbeWorkspaceKindName,
					"--type=json", "-p", probePatch)
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(patchProbe, timeout, interval).Should(Succeed())

			By("overriding the activityRules with a single fast catch-all pause rule")
			rulesPatch := `[` +
				`{"op":"replace","path":"/spec/activityRules","value":[` +
				`{"config":{"secondsSinceActive":16,"minRunningSeconds":0},"match":[],"effect":{"pauseWorkspace":true}}` +
				`]}]`
			patchRules := func() error {
				cmd := exec.Command("kubectl", "patch", "workspacekind", failingProbeWorkspaceKindName,
					"--type=json", "-p", rulesPatch)
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(patchRules, timeout, interval).Should(Succeed())

			By("creating a Workspace of the failing probe WorkspaceKind")
			failingWorkspaceYAML, err := utils.RenderActivityWorkspace(
				filepath.Join(projectDir, "manifests/kustomize/samples/jupyterlab_v1beta1_workspace.yaml"),
				failingProbeWorkspaceName,
				failingProbeWorkspaceKindName,
			)
			Expect(err).NotTo(HaveOccurred())

			applyFailingWorkspace := func() error {
				cmd := exec.Command("kubectl", "apply", "-n", workspaceNamespace, "-f", "-")
				cmd.Stdin = strings.NewReader(failingWorkspaceYAML)
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(applyFailingWorkspace, timeout, interval).Should(Succeed())

			By("waiting for the Workspace to reach 'Running' state")
			verifyRunning := func(g Gomega) error {
				statusState, err := utils.GetWorkspaceJSONPath(failingProbeWorkspaceName, workspaceNamespace, "{.status.state}")
				g.Expect(err).NotTo(HaveOccurred())
				if statusState != string(kubefloworgv1beta1.WorkspaceStateRunning) {
					return fmt.Errorf("workspace not running yet, current state: %q", statusState)
				}
				return nil
			}
			Eventually(verifyRunning, timeout, interval).Should(Succeed())

			By("validating that the activity probe runs and records a Failure result")
			verifyProbeFailed := func(g Gomega) error {
				probeResult, err := utils.GetWorkspaceJSONPath(
					failingProbeWorkspaceName, workspaceNamespace, "{.status.activity.lastProbe.result}")
				g.Expect(err).NotTo(HaveOccurred())
				if probeResult != string(kubefloworgv1beta1.WorkspaceProbeResultFailure) {
					return fmt.Errorf("probe result is %q, expected Failure", probeResult)
				}
				return nil
			}
			Eventually(verifyProbeFailed, activityTimeout, interval).Should(Succeed())

			By("verifying that the Workspace is NOT paused, because a failing probe does not trigger pause")
			checkNotPaused := func(g Gomega) {
				paused, err := utils.GetWorkspaceJSONPath(failingProbeWorkspaceName, workspaceNamespace, "{.spec.paused}")
				g.Expect(err).NotTo(HaveOccurred())
				g.Expect(paused).To(SatisfyAny(BeEmpty(), Equal("false")), "workspace should not be paused when probe fails")
			}
			Consistently(checkNotPaused, 15*time.Second, interval).Should(Succeed())
		})

		It("should NOT pause a Workspace when eligibleAfter arrives before the next probe is due", func() {

			By("creating a WorkspaceKind with probeInterval=30s and minRunningSeconds=15s")
			staleWorkspaceKindYAML, err := utils.RenderActivityWorkspaceKind(
				filepath.Join(projectDir, "manifests/kustomize/samples/jupyterlab_v1beta1_workspacekind.yaml"),
				staleWorkspaceKindName,
			)
			Expect(err).NotTo(HaveOccurred())

			applyStaleWorkspaceKind := func() error {
				cmd := exec.Command("kubectl", "apply", "-f", "-")
				cmd.Stdin = strings.NewReader(staleWorkspaceKindYAML)
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(applyStaleWorkspaceKind, timeout, interval).Should(Succeed())

			By("overriding the activityProbe with inactivity script and 30s probeInterval")
			const inactiveProbeScript = `#!/usr/bin/env bash\n` +
				`echo '{\"last_activity\": \"2000-01-01T00:00:00Z\"}' > \"$OUTPUT_JSON_PATH\"\nexit 0\n`
			probePatch := `[` +
				`{"op":"replace","path":"/spec/podTemplate/activityProbe","value":{` +
				`"minProbeIntervalSeconds":1,` +
				`"probeIntervalSeconds":30,` +
				`"podExec":{"timeoutSeconds":30,"script":"` + inactiveProbeScript + `"}` +
				`}}]`
			patchProbe := func() error {
				cmd := exec.Command("kubectl", "patch", "workspacekind", staleWorkspaceKindName,
					"--type=json", "-p", probePatch)
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(patchProbe, timeout, interval).Should(Succeed())

			By("overriding activityRules with secondsSinceActive=16 and minRunningSeconds=15")
			rulesPatch := `[` +
				`{"op":"replace","path":"/spec/activityRules","value":[` +
				`{"config":{"secondsSinceActive":16,"minRunningSeconds":15},"match":[],"effect":{"pauseWorkspace":true}}` +
				`]}]`
			patchRules := func() error {
				cmd := exec.Command("kubectl", "patch", "workspacekind", staleWorkspaceKindName,
					"--type=json", "-p", rulesPatch)
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(patchRules, timeout, interval).Should(Succeed())

			By("creating a Workspace of the stale activity WorkspaceKind")
			staleWorkspaceYAML, err := utils.RenderActivityWorkspace(
				filepath.Join(projectDir, "manifests/kustomize/samples/jupyterlab_v1beta1_workspace.yaml"),
				staleWorkspaceName,
				staleWorkspaceKindName,
			)
			Expect(err).NotTo(HaveOccurred())

			applyStaleWorkspace := func() error {
				cmd := exec.Command("kubectl", "apply", "-n", workspaceNamespace, "-f", "-")
				cmd.Stdin = strings.NewReader(staleWorkspaceYAML)
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(applyStaleWorkspace, timeout, interval).Should(Succeed())

			By("waiting for the Workspace to reach 'Running' state")
			verifyRunning := func(g Gomega) error {
				statusState, err := utils.GetWorkspaceJSONPath(staleWorkspaceName, workspaceNamespace, "{.status.state}")
				g.Expect(err).NotTo(HaveOccurred())
				if statusState != string(kubefloworgv1beta1.WorkspaceStateRunning) {
					return fmt.Errorf("workspace not running yet, current state: %q", statusState)
				}
				return nil
			}
			Eventually(verifyRunning, timeout, interval).Should(Succeed())

			By("validating that the initial probe runs and populates eligibleAfter based on stale inactivity")
			const staleEligibleAfter = "946684816000" // 2000-01-01T00:00:00Z + 16s
			verifyEligiblePopulated := func(g Gomega) error {
				eligibleAfterStr, err := utils.GetWorkspaceJSONPath(
					staleWorkspaceName, workspaceNamespace, "{.status.activity.rules.pauseWorkspace.eligibleAfter}")
				g.Expect(err).NotTo(HaveOccurred())
				if eligibleAfterStr != staleEligibleAfter {
					return fmt.Errorf("eligibleAfter is %q, expected %q", eligibleAfterStr, staleEligibleAfter)
				}
				return nil
			}
			Eventually(verifyEligiblePopulated, activityTimeout, interval).Should(Succeed())

			By("triggering intermediate reconciles after minRunningSeconds (15s) " +
				"has passed but before the next probe (30s) is due")
			time.Sleep(18 * time.Second)
			patchAnnotation := func() error {
				cmd := exec.Command("kubectl", "annotate", "workspace", staleWorkspaceName,
					"-n", workspaceNamespace, fmt.Sprintf("test.reconcile=%d", time.Now().UnixNano()), "--overwrite")
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(patchAnnotation, timeout, interval).Should(Succeed())

			By("verifying that the Workspace is NOT paused at eligibleAfter because a fresh probe has not run yet")
			checkNotPausedYet := func(g Gomega) {
				paused, err := utils.GetWorkspaceJSONPath(staleWorkspaceName, workspaceNamespace, "{.spec.paused}")
				g.Expect(err).NotTo(HaveOccurred())
				g.Expect(paused).To(SatisfyAny(BeEmpty(), Equal("false")), "workspace should not be paused before fresh probe runs")

				eligibleAfterStr, err := utils.GetWorkspaceJSONPath(
					staleWorkspaceName, workspaceNamespace, "{.status.activity.rules.pauseWorkspace.eligibleAfter}")
				g.Expect(err).NotTo(HaveOccurred())
				g.Expect(eligibleAfterStr).To(Equal(staleEligibleAfter), "eligibleAfter should be preserved during !due reconciles")

				eligibleAfter, err := strconv.ParseInt(eligibleAfterStr, 10, 64)
				g.Expect(err).NotTo(HaveOccurred())
				g.Expect(time.Now().UnixMilli()).To(BeNumerically(">", eligibleAfter), "current time should be past eligibleAfter")
			}
			Consistently(checkNotPausedYet, 5*time.Second, interval).Should(Succeed())

			By("waiting for the fresh probe (at ~30s) to run and confirm inactivity, which triggers pausing")
			verifyPaused := func(g Gomega) error {
				paused, err := utils.GetWorkspaceJSONPath(staleWorkspaceName, workspaceNamespace, "{.spec.paused}")
				g.Expect(err).NotTo(HaveOccurred())
				if paused != "true" {
					return fmt.Errorf("workspace not paused yet, spec.paused=%q", paused)
				}
				return nil
			}
			Eventually(verifyPaused, activityTimeout, interval).Should(Succeed())
		})

		It("should automatically pause an inactive Workspace when podExec probe reports has_activity: false", func() {

			By("creating an activity-rules-enabled WorkspaceKind (podExec probe reporting has_activity: false)")
			hasActivityFalseWorkspaceKindYAML, err := utils.RenderActivityWorkspaceKind(
				filepath.Join(projectDir, "manifests/kustomize/samples/jupyterlab_v1beta1_workspacekind.yaml"),
				hasActivityFalseWorkspaceKindName,
			)
			Expect(err).NotTo(HaveOccurred())

			applyKind := func() error {
				cmd := exec.Command("kubectl", "apply", "-f", "-")
				cmd.Stdin = strings.NewReader(hasActivityFalseWorkspaceKindYAML)
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(applyKind, timeout, interval).Should(Succeed())

			By("overriding the activityProbe with a fast podExec probe reporting has_activity: false")
			// - has_activity: false causes parsePodExecOutput to return nil LastActivity
			// - because lastActivity is initially 0 (unset), the controller initializes it
			//   to status.lastRunningTime, allowing the Workspace to become eligible for pause
			const hasActivityFalseProbeScript = `#!/usr/bin/env bash\n` +
				`echo '{\"has_activity\": false}' > \"$OUTPUT_JSON_PATH\"\nexit 0\n`
			probePatch := `[` +
				`{"op":"replace","path":"/spec/podTemplate/activityProbe","value":{` +
				`"minProbeIntervalSeconds":1,` +
				`"probeIntervalSeconds":10,` +
				`"podExec":{"timeoutSeconds":30,"script":"` + hasActivityFalseProbeScript + `"}` +
				`}}]`
			patchProbe := func() error {
				cmd := exec.Command("kubectl", "patch", "workspacekind", hasActivityFalseWorkspaceKindName,
					"--type=json", "-p", probePatch)
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(patchProbe, timeout, interval).Should(Succeed())

			By("overriding the activityRules with a single fast catch-all pause rule")
			// - secondsSinceActive=16 (minimum allowed)
			// - minRunningSeconds=15
			rulesPatch := `[` +
				`{"op":"replace","path":"/spec/activityRules","value":[` +
				`{"config":{"secondsSinceActive":16,"minRunningSeconds":15},"match":[],"effect":{"pauseWorkspace":true}}` +
				`]}]`
			patchRules := func() error {
				cmd := exec.Command("kubectl", "patch", "workspacekind", hasActivityFalseWorkspaceKindName,
					"--type=json", "-p", rulesPatch)
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(patchRules, timeout, interval).Should(Succeed())

			By("creating a Workspace of the has_activity: false WorkspaceKind")
			hasActivityFalseWorkspaceYAML, err := utils.RenderActivityWorkspace(
				filepath.Join(projectDir, "manifests/kustomize/samples/jupyterlab_v1beta1_workspace.yaml"),
				hasActivityFalseWorkspaceName,
				hasActivityFalseWorkspaceKindName,
			)
			Expect(err).NotTo(HaveOccurred())

			applyWorkspace := func() error {
				cmd := exec.Command("kubectl", "apply", "-n", workspaceNamespace, "-f", "-")
				cmd.Stdin = strings.NewReader(hasActivityFalseWorkspaceYAML)
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(applyWorkspace, timeout, interval).Should(Succeed())

			By("waiting for the Workspace to reach 'Running' state")
			verifyRunning := func(g Gomega) error {
				statusState, err := utils.GetWorkspaceJSONPath(hasActivityFalseWorkspaceName, workspaceNamespace, "{.status.state}")
				g.Expect(err).NotTo(HaveOccurred())
				if statusState != string(kubefloworgv1beta1.WorkspaceStateRunning) {
					return fmt.Errorf("workspace not running yet, current state: %q", statusState)
				}
				return nil
			}
			Eventually(verifyRunning, timeout, interval).Should(Succeed())

			By("validating that the probe runs successfully and initializes lastActivity to lastRunningTime")
			verifyActivityInitialized := func(g Gomega) error {
				probeResult, err := utils.GetWorkspaceJSONPath(
					hasActivityFalseWorkspaceName, workspaceNamespace, "{.status.activity.lastProbe.result}")
				g.Expect(err).NotTo(HaveOccurred())
				if probeResult != string(kubefloworgv1beta1.WorkspaceProbeResultSuccess) {
					return fmt.Errorf("probe result is %q (not Success)", probeResult)
				}

				lastRunningTime, err := utils.GetWorkspaceJSONPath(
					hasActivityFalseWorkspaceName, workspaceNamespace, "{.status.lastRunningTime}")
				g.Expect(err).NotTo(HaveOccurred())
				if lastRunningTime == "" || lastRunningTime == "0" {
					return fmt.Errorf("lastRunningTime not populated yet")
				}

				lastActivity, err := utils.GetWorkspaceJSONPath(
					hasActivityFalseWorkspaceName, workspaceNamespace, "{.status.activity.lastActivity}")
				g.Expect(err).NotTo(HaveOccurred())
				if lastActivity != lastRunningTime {
					return fmt.Errorf("lastActivity (%q) does not match lastRunningTime (%q)", lastActivity, lastRunningTime)
				}

				eligibleAfter, err := utils.GetWorkspaceJSONPath(
					hasActivityFalseWorkspaceName, workspaceNamespace, "{.status.activity.rules.pauseWorkspace.eligibleAfter}")
				g.Expect(err).NotTo(HaveOccurred())
				if eligibleAfter == "" || eligibleAfter == "0" {
					return fmt.Errorf("eligibleAfter not populated yet")
				}

				return nil
			}
			Eventually(verifyActivityInitialized, activityTimeout, interval).Should(Succeed())

			By("validating that the Workspace is automatically paused due to inactivity")
			verifyPaused := func(g Gomega) error {
				paused, err := utils.GetWorkspaceJSONPath(hasActivityFalseWorkspaceName, workspaceNamespace, "{.spec.paused}")
				g.Expect(err).NotTo(HaveOccurred())
				if paused != "true" {
					return fmt.Errorf("workspace not paused yet, spec.paused=%q", paused)
				}
				return nil
			}
			Eventually(verifyPaused, activityTimeout, interval).Should(Succeed())

			By("validating that the Workspace reaches the 'Paused' state")
			verifyPausedState := func(g Gomega) error {
				statusState, err := utils.GetWorkspaceJSONPath(hasActivityFalseWorkspaceName, workspaceNamespace, "{.status.state}")
				g.Expect(err).NotTo(HaveOccurred())
				if statusState != string(kubefloworgv1beta1.WorkspaceStatePaused) {
					return fmt.Errorf("workspace not in Paused state yet, current state: %q", statusState)
				}
				return nil
			}
			Eventually(verifyPausedState, activityTimeout, interval).Should(Succeed())

			By("unpausing/restarting the paused Workspace")
			unpauseWorkspace := func() error {
				cmd := exec.Command("kubectl", "patch", "workspace", hasActivityFalseWorkspaceName,
					"-n", workspaceNamespace, "--type=merge", "-p", `{"spec":{"paused":false}}`)
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(unpauseWorkspace, timeout, interval).Should(Succeed())

			By("waiting for the restarted Workspace to reach 'Running' state again")
			Eventually(verifyRunning, timeout, interval).Should(Succeed())

			By("verifying that the restarted Workspace stays Running and is not immediately paused")
			verifyStaysRunning := func(g Gomega) error {
				paused, err := utils.GetWorkspaceJSONPath(hasActivityFalseWorkspaceName, workspaceNamespace, "{.spec.paused}")
				g.Expect(err).NotTo(HaveOccurred())
				if paused == "true" {
					return fmt.Errorf("workspace was immediately paused after restart")
				}
				statusState, err := utils.GetWorkspaceJSONPath(hasActivityFalseWorkspaceName, workspaceNamespace, "{.status.state}")
				g.Expect(err).NotTo(HaveOccurred())
				if statusState != string(kubefloworgv1beta1.WorkspaceStateRunning) {
					return fmt.Errorf("workspace state is %q, expected Running", statusState)
				}
				return nil
			}
			Consistently(verifyStaysRunning, 10*time.Second, interval).Should(Succeed())
		})
	})

	Context("Warning Events", func() {

		AfterAll(func() {
			By("deleting the ResourceQuota if present")
			cmd := exec.Command("kubectl", "delete", "resourcequota", stsWarningQuotaName,
				"-n", workspaceNamespace, "--ignore-not-found=true",
			)
			_, _ = utils.Run(cmd)

			By("deleting the pod warning Workspace")
			cmd = exec.Command("kubectl", "delete", "workspace", warningPodWorkspaceName,
				"-n", workspaceNamespace, "--ignore-not-found=true", "--wait",
				fmt.Sprintf("--timeout=%s", timeout),
			)
			_, _ = utils.Run(cmd)

			By("deleting the sts warning Workspace")
			cmd = exec.Command("kubectl", "delete", "workspace", warningStsWorkspaceName,
				"-n", workspaceNamespace, "--ignore-not-found=true", "--wait",
				fmt.Sprintf("--timeout=%s", timeout),
			)
			_, _ = utils.Run(cmd)

			By("deleting the warning secret if present")
			cmd = exec.Command("kubectl", "delete", "secret", warningSecretName,
				"-n", workspaceNamespace, "--ignore-not-found=true",
			)
			_, _ = utils.Run(cmd)

			By("deleting the warning WorkspaceKind")
			cmd = exec.Command("kubectl", "delete", "workspacekind", warningWorkspaceKindName,
				"--ignore-not-found=true",
			)
			_, _ = utils.Run(cmd)
		})

		It("should reconcile Workspace into Error state when a Warning Event is posted for the owned Pod", func() {
			By("creating a WorkspaceKind for the warning events test")
			kindYAML, err := utils.RenderActivityWorkspaceKind(
				filepath.Join(projectDir, "manifests/kustomize/samples/jupyterlab_v1beta1_workspacekind.yaml"),
				warningWorkspaceKindName,
			)
			Expect(err).NotTo(HaveOccurred())

			applyKind := func() error {
				cmd := exec.Command("kubectl", "apply", "-f", "-")
				cmd.Stdin = strings.NewReader(kindYAML)
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(applyKind, timeout, interval).Should(Succeed())

			By("creating a Workspace that references a missing secret volume to trigger a Pod Warning event")
			workspaceYAML, err := utils.RenderActivityWorkspace(
				filepath.Join(projectDir, "manifests/kustomize/samples/jupyterlab_v1beta1_workspace.yaml"),
				warningPodWorkspaceName,
				warningWorkspaceKindName,
			)
			Expect(err).NotTo(HaveOccurred())

			// Replace the secretName with a non-existent secret to cause a mount failure Warning event
			workspaceYAML = strings.Replace(workspaceYAML, "workspace-secret", warningSecretName, 1)

			applyWorkspace := func() error {
				cmd := exec.Command("kubectl", "apply", "-f", "-", "-n", workspaceNamespace)
				cmd.Stdin = strings.NewReader(workspaceYAML)
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(applyWorkspace, timeout, interval).Should(Succeed())

			By("verifying that the workspace status records owned Pod and StatefulSet UIDs")
			var podUID, podName string
			verifyUIDsRecorded := func(g Gomega) error {
				var err error
				podUID, err = utils.GetWorkspaceJSONPath(
					warningPodWorkspaceName, workspaceNamespace, "{.status.podTemplatePod.uid}")
				g.Expect(err).NotTo(HaveOccurred())
				if podUID == "" {
					return fmt.Errorf("pod UID not yet recorded in workspace status")
				}

				podName, err = utils.GetWorkspaceJSONPath(
					warningPodWorkspaceName, workspaceNamespace, "{.status.podTemplatePod.name}")
				g.Expect(err).NotTo(HaveOccurred())
				if podName == "" {
					return fmt.Errorf("pod name not yet recorded in workspace status")
				}

				stsUID, err := utils.GetWorkspaceJSONPath(
					warningPodWorkspaceName, workspaceNamespace, "{.status.podTemplateStatefulSet.uid}")
				g.Expect(err).NotTo(HaveOccurred())
				if stsUID == "" {
					return fmt.Errorf("statefulSet UID not yet recorded in workspace status")
				}

				return nil
			}
			Eventually(verifyUIDsRecorded, timeout, interval).Should(Succeed())

			By("waiting for the workspace to transition to Error state due to the Pod Warning event")
			verifyPodWarningErrorState := func(g Gomega) error {
				statusState, err := utils.GetWorkspaceJSONPath(
					warningPodWorkspaceName, workspaceNamespace, "{.status.state}")
				g.Expect(err).NotTo(HaveOccurred())

				if statusState != string(kubefloworgv1beta1.WorkspaceStateError) {
					return fmt.Errorf("workspace not in Error state yet, currently %q", statusState)
				}

				statusStateMessage, err := utils.GetWorkspaceJSONPath(
					warningPodWorkspaceName, workspaceNamespace, "{.status.stateMessage}")
				g.Expect(err).NotTo(HaveOccurred())

				g.Expect(statusStateMessage).To(ContainSubstring("Workspace Pod has warning event:"))
				g.Expect(statusStateMessage).To(ContainSubstring(warningSecretName))
				return nil
			}
			Eventually(verifyPodWarningErrorState, timeout, interval).Should(Succeed())

			By("posting a custom Warning event for the Pod to verify event-driven reconciliation updates stateMessage")
			customWarningMsg := "MountVolume.SetUp custom failure message for pod"
			eventYAML := fmt.Sprintf(`apiVersion: v1
kind: Event
metadata:
  name: e2e-custom-pod-warning-%d
  namespace: %s
involvedObject:
  apiVersion: v1
  kind: Pod
  name: %s
  namespace: %s
  uid: %s
type: Warning
reason: FailedMount
message: %q
lastTimestamp: %q
`, time.Now().UnixNano(), workspaceNamespace, podName, workspaceNamespace,
				podUID, customWarningMsg, time.Now().Add(5*time.Minute).UTC().Format(time.RFC3339))

			cmd := exec.Command("kubectl", "create", "-f", "-")
			cmd.Stdin = strings.NewReader(eventYAML)
			_, err = utils.Run(cmd)
			Expect(err).NotTo(HaveOccurred())

			verifyCustomWarningUpdated := func(g Gomega) error {
				statusStateMessage, err := utils.GetWorkspaceJSONPath(
					warningPodWorkspaceName, workspaceNamespace, "{.status.stateMessage}")
				g.Expect(err).NotTo(HaveOccurred())

				if !strings.Contains(statusStateMessage, customWarningMsg) {
					return fmt.Errorf("expected stateMessage to contain custom warning, got: %s", statusStateMessage)
				}
				return nil
			}
			Eventually(verifyCustomWarningUpdated, timeout, interval).Should(Succeed())

			By("creating the missing secret and verifying that the workspace recovers to Running")
			cmd = exec.Command("kubectl", "create", "secret", "generic", warningSecretName,
				"-n", workspaceNamespace, "--from-literal=dummy=value")
			_, err = utils.Run(cmd)
			Expect(err).NotTo(HaveOccurred())

			verifyRecoveredToRunning := func(g Gomega) error {
				statusState, err := utils.GetWorkspaceJSONPath(
					warningPodWorkspaceName, workspaceNamespace, "{.status.state}")
				g.Expect(err).NotTo(HaveOccurred())

				if statusState != string(kubefloworgv1beta1.WorkspaceStateRunning) {
					return fmt.Errorf("workspace not Running yet, state=%q", statusState)
				}
				return nil
			}
			Eventually(verifyRecoveredToRunning, timeout, interval).Should(Succeed())

			By("posting a Normal event for the Pod and ensuring the workspace remains in Running state")
			normalEventYAML := fmt.Sprintf(`apiVersion: v1
kind: Event
metadata:
  name: e2e-normal-pod-event-%d
  namespace: %s
involvedObject:
  apiVersion: v1
  kind: Pod
  name: %s
  namespace: %s
  uid: %s
type: Normal
reason: Scheduled
message: "Successfully assigned pod to node"
lastTimestamp: %q
`, time.Now().UnixNano(), workspaceNamespace, podName, workspaceNamespace,
				podUID, time.Now().UTC().Format(time.RFC3339))

			cmd = exec.Command("kubectl", "create", "-f", "-")
			cmd.Stdin = strings.NewReader(normalEventYAML)
			_, err = utils.Run(cmd)
			Expect(err).NotTo(HaveOccurred())

			verifyStaysRunning := func(g Gomega) error {
				statusState, err := utils.GetWorkspaceJSONPath(
					warningPodWorkspaceName, workspaceNamespace, "{.status.state}")
				g.Expect(err).NotTo(HaveOccurred())
				if statusState != string(kubefloworgv1beta1.WorkspaceStateRunning) {
					return fmt.Errorf("workspace left Running state: %q", statusState)
				}
				return nil
			}
			Consistently(verifyStaysRunning, 10*time.Second, interval).Should(Succeed())

			By("deleting the pod warning Workspace")
			cmd = exec.Command("kubectl", "delete", "workspace", warningPodWorkspaceName,
				"-n", workspaceNamespace, "--wait", fmt.Sprintf("--timeout=%s", timeout),
			)
			_, err = utils.Run(cmd)
			Expect(err).NotTo(HaveOccurred())

			By("deleting the warning secret")
			cmd = exec.Command("kubectl", "delete", "secret", warningSecretName,
				"-n", workspaceNamespace, "--ignore-not-found=true",
			)
			_, _ = utils.Run(cmd)
		})

		It("should reconcile Workspace into Error state when a Warning Event is posted for the owned StatefulSet", func() {
			By("creating a ResourceQuota with 0 pods to prevent Pod creation from the StatefulSet")
			quotaYAML := fmt.Sprintf(`apiVersion: v1
kind: ResourceQuota
metadata:
  name: %s
  namespace: %s
spec:
  hard:
    pods: "0"
`, stsWarningQuotaName, workspaceNamespace)

			applyQuota := func() error {
				cmd := exec.Command("kubectl", "apply", "-f", "-")
				cmd.Stdin = strings.NewReader(quotaYAML)
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(applyQuota, timeout, interval).Should(Succeed())

			By("creating a Workspace that will trigger a StatefulSet Warning event due to exceeded quota")
			workspaceYAML, err := utils.RenderActivityWorkspace(
				filepath.Join(projectDir, "manifests/kustomize/samples/jupyterlab_v1beta1_workspace.yaml"),
				warningStsWorkspaceName,
				warningWorkspaceKindName,
			)
			Expect(err).NotTo(HaveOccurred())

			applyWorkspace := func() error {
				cmd := exec.Command("kubectl", "apply", "-f", "-", "-n", workspaceNamespace)
				cmd.Stdin = strings.NewReader(workspaceYAML)
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(applyWorkspace, timeout, interval).Should(Succeed())

			By("verifying that the StatefulSet UID is recorded in the Workspace status")
			var stsUID, stsName string
			verifyStsUIDRecorded := func(g Gomega) error {
				var err error
				stsUID, err = utils.GetWorkspaceJSONPath(
					warningStsWorkspaceName, workspaceNamespace, "{.status.podTemplateStatefulSet.uid}")
				g.Expect(err).NotTo(HaveOccurred())
				if stsUID == "" {
					return fmt.Errorf("statefulSet UID not yet recorded in workspace status")
				}

				stsName, err = utils.GetWorkspaceJSONPath(
					warningStsWorkspaceName, workspaceNamespace, "{.status.podTemplateStatefulSet.name}")
				g.Expect(err).NotTo(HaveOccurred())
				if stsName == "" {
					return fmt.Errorf("statefulSet name not yet recorded in workspace status")
				}

				return nil
			}
			Eventually(verifyStsUIDRecorded, timeout, interval).Should(Succeed())

			By("waiting for the workspace to transition to Error state due to the StatefulSet Warning event")
			verifyStsWarningErrorState := func(g Gomega) error {
				statusState, err := utils.GetWorkspaceJSONPath(
					warningStsWorkspaceName, workspaceNamespace, "{.status.state}")
				g.Expect(err).NotTo(HaveOccurred())

				if statusState != string(kubefloworgv1beta1.WorkspaceStateError) {
					return fmt.Errorf("workspace not in Error state yet, currently %q", statusState)
				}

				statusStateMessage, err := utils.GetWorkspaceJSONPath(
					warningStsWorkspaceName, workspaceNamespace, "{.status.stateMessage}")
				g.Expect(err).NotTo(HaveOccurred())

				g.Expect(statusStateMessage).To(ContainSubstring("Workspace StatefulSet has warning event:"))
				g.Expect(statusStateMessage).To(ContainSubstring(stsWarningQuotaName))
				return nil
			}
			Eventually(verifyStsWarningErrorState, timeout, interval).Should(Succeed())

			By("posting a custom Warning event for the StatefulSet to verify event-driven reconciliation updates stateMessage")
			customStsWarningMsg := "create Pod in StatefulSet custom failure message"
			eventYAML := fmt.Sprintf(`apiVersion: v1
kind: Event
metadata:
  name: e2e-custom-sts-warning-%d
  namespace: %s
involvedObject:
  apiVersion: apps/v1
  kind: StatefulSet
  name: %s
  namespace: %s
  uid: %s
type: Warning
reason: FailedCreate
message: %q
lastTimestamp: %q
`, time.Now().UnixNano(), workspaceNamespace, stsName, workspaceNamespace,
				stsUID, customStsWarningMsg, time.Now().Add(5*time.Minute).UTC().Format(time.RFC3339))

			cmd := exec.Command("kubectl", "create", "-f", "-")
			cmd.Stdin = strings.NewReader(eventYAML)
			_, err = utils.Run(cmd)
			Expect(err).NotTo(HaveOccurred())

			verifyCustomStsWarningUpdated := func(g Gomega) error {
				statusStateMessage, err := utils.GetWorkspaceJSONPath(
					warningStsWorkspaceName, workspaceNamespace, "{.status.stateMessage}")
				g.Expect(err).NotTo(HaveOccurred())

				if !strings.Contains(statusStateMessage, customStsWarningMsg) {
					return fmt.Errorf("expected stateMessage to contain custom warning, got: %s", statusStateMessage)
				}
				return nil
			}
			Eventually(verifyCustomStsWarningUpdated, timeout, interval).Should(Succeed())

			By("deleting the ResourceQuota to allow Pod creation")
			cmd = exec.Command("kubectl", "delete", "resourcequota", stsWarningQuotaName,
				"-n", workspaceNamespace, "--wait",
			)
			_, err = utils.Run(cmd)
			Expect(err).NotTo(HaveOccurred())

			By("verifying that the workspace recovers to Running once the Pod is created")
			verifyStsRecoveredToRunning := func(g Gomega) error {
				statusState, err := utils.GetWorkspaceJSONPath(
					warningStsWorkspaceName, workspaceNamespace, "{.status.state}")
				g.Expect(err).NotTo(HaveOccurred())

				if statusState != string(kubefloworgv1beta1.WorkspaceStateRunning) {
					return fmt.Errorf("workspace not Running yet, state=%q", statusState)
				}
				return nil
			}
			Eventually(verifyStsRecoveredToRunning, timeout, interval).Should(Succeed())

			By("deleting the sts warning Workspace")
			cmd = exec.Command("kubectl", "delete", "workspace", warningStsWorkspaceName,
				"-n", workspaceNamespace, "--wait", fmt.Sprintf("--timeout=%s", timeout),
			)
			_, err = utils.Run(cmd)
			Expect(err).NotTo(HaveOccurred())

			By("deleting the warning WorkspaceKind")
			cmd = exec.Command("kubectl", "delete", "workspacekind", warningWorkspaceKindName,
				"--ignore-not-found=true",
			)
			_, _ = utils.Run(cmd)
		})
	})

	Context("Warning Events (watch disabled)", func() {
		//
		// These specs cover the `--watch-warning-events=false` kill switch, which exists so that an
		// operator can drop the controller's cluster-wide Event cache (whose size is bounded only by
		// the API server's `--event-ttl`) without rolling back to an older image.
		//
		// Disabling the watch must NOT disable Warning Event reporting: the controller keeps reading
		// Events, but directly from the API server instead of from a local cache. That read uses a
		// real `involvedObject.uid` field selector, which the API server rejects if the field label
		// is wrong, so it can only be exercised end-to-end.
		//

		BeforeAll(func() {
			By("disabling the Warning Event watch on the controller")
			setControllerEnv(watchWarningEventsEnvVar, "false")
		})

		AfterAll(func() {
			By("deleting the warning-off Workspace")
			cmd := exec.Command("kubectl", "delete", "workspace", warningOffWorkspaceName,
				"-n", workspaceNamespace, "--ignore-not-found=true", "--wait",
				fmt.Sprintf("--timeout=%s", timeout),
			)
			_, _ = utils.Run(cmd)

			By("deleting the warning-off secret if present")
			cmd = exec.Command("kubectl", "delete", "secret", warningOffSecretName,
				"-n", workspaceNamespace, "--ignore-not-found=true",
			)
			_, _ = utils.Run(cmd)

			By("deleting the warning-off WorkspaceKind")
			cmd = exec.Command("kubectl", "delete", "workspacekind", warningOffWorkspaceKindName,
				"--ignore-not-found=true",
			)
			_, _ = utils.Run(cmd)

			By("re-enabling the Warning Event watch on the controller")
			setControllerEnv(watchWarningEventsEnvVar, "")
		})

		It("should still report Warning Events in the Workspace status, without watching them", func() {
			By("creating a WorkspaceKind for the warning-off test")
			kindYAML, err := utils.RenderActivityWorkspaceKind(
				filepath.Join(projectDir, "manifests/kustomize/samples/jupyterlab_v1beta1_workspacekind.yaml"),
				warningOffWorkspaceKindName,
			)
			Expect(err).NotTo(HaveOccurred())

			applyKind := func() error {
				cmd := exec.Command("kubectl", "apply", "-f", "-")
				cmd.Stdin = strings.NewReader(kindYAML)
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(applyKind, timeout, interval).Should(Succeed())

			By("creating a Workspace that references a missing secret volume to trigger a Pod Warning event")
			workspaceYAML, err := utils.RenderActivityWorkspace(
				filepath.Join(projectDir, "manifests/kustomize/samples/jupyterlab_v1beta1_workspace.yaml"),
				warningOffWorkspaceName,
				warningOffWorkspaceKindName,
			)
			Expect(err).NotTo(HaveOccurred())

			// Replace the secretName with a non-existent secret to cause a mount failure Warning event
			workspaceYAML = strings.Replace(workspaceYAML, "workspace-secret", warningOffSecretName, 1)

			applyWorkspace := func() error {
				cmd := exec.Command("kubectl", "apply", "-f", "-", "-n", workspaceNamespace)
				cmd.Stdin = strings.NewReader(workspaceYAML)
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(applyWorkspace, timeout, interval).Should(Succeed())

			By("verifying that the workspace status records the owned Pod UID")
			var podUID, podName string
			verifyUIDsRecorded := func(g Gomega) error {
				var err error
				podUID, err = utils.GetWorkspaceJSONPath(
					warningOffWorkspaceName, workspaceNamespace, "{.status.podTemplatePod.uid}")
				g.Expect(err).NotTo(HaveOccurred())
				if podUID == "" {
					return fmt.Errorf("pod UID not yet recorded in workspace status")
				}

				podName, err = utils.GetWorkspaceJSONPath(
					warningOffWorkspaceName, workspaceNamespace, "{.status.podTemplatePod.name}")
				g.Expect(err).NotTo(HaveOccurred())
				if podName == "" {
					return fmt.Errorf("pod name not yet recorded in workspace status")
				}

				return nil
			}
			Eventually(verifyUIDsRecorded, timeout, interval).Should(Succeed())

			//
			// NOTE: with the watch disabled, nothing reconciles the Workspace when the Warning Event
			//       is posted. Reaching the Error state therefore relies on the requeue performed
			//       while the Workspace is Pending, and on the Event being read directly from the
			//       API server (the read fails outright if the field selector is not a valid
			//       `v1.Event` field label).
			//
			By("waiting for the workspace to transition to Error state due to the Pod Warning event")
			verifyPodWarningErrorState := func(g Gomega) error {
				statusState, err := utils.GetWorkspaceJSONPath(
					warningOffWorkspaceName, workspaceNamespace, "{.status.state}")
				g.Expect(err).NotTo(HaveOccurred())

				if statusState != string(kubefloworgv1beta1.WorkspaceStateError) {
					return fmt.Errorf("workspace not in Error state yet, currently %q", statusState)
				}

				statusStateMessage, err := utils.GetWorkspaceJSONPath(
					warningOffWorkspaceName, workspaceNamespace, "{.status.stateMessage}")
				g.Expect(err).NotTo(HaveOccurred())

				g.Expect(statusStateMessage).To(ContainSubstring("Workspace Pod has warning event:"))
				g.Expect(statusStateMessage).To(ContainSubstring(warningOffSecretName))
				return nil
			}
			Eventually(verifyPodWarningErrorState, timeout, interval).Should(Succeed())

			By("waiting for the Workspace status to settle")
			var settledStateMessage string
			Eventually(func(g Gomega) error {
				statusStateMessage, err := utils.GetWorkspaceJSONPath(
					warningOffWorkspaceName, workspaceNamespace, "{.status.stateMessage}")
				g.Expect(err).NotTo(HaveOccurred())

				if statusStateMessage != settledStateMessage {
					settledStateMessage = statusStateMessage
					return fmt.Errorf("stateMessage is still changing, currently %q", statusStateMessage)
				}
				return nil
			}, timeout, 5*time.Second).Should(Succeed())

			By("posting a custom Warning event for the Pod, which must NOT trigger a reconcile")
			customWarningMsg := "MountVolume.SetUp custom failure message for pod (watch disabled)"
			eventYAML := fmt.Sprintf(`apiVersion: v1
kind: Event
metadata:
  name: e2e-warning-off-pod-warning-%d
  namespace: %s
involvedObject:
  apiVersion: v1
  kind: Pod
  name: %s
  namespace: %s
  uid: %s
type: Warning
reason: FailedMount
message: %q
lastTimestamp: %q
`, time.Now().UnixNano(), workspaceNamespace, podName, workspaceNamespace,
				podUID, customWarningMsg, time.Now().Add(5*time.Minute).UTC().Format(time.RFC3339))

			cmd := exec.Command("kubectl", "create", "-f", "-")
			cmd.Stdin = strings.NewReader(eventYAML)
			_, err = utils.Run(cmd)
			Expect(err).NotTo(HaveOccurred())

			verifyStateMessageUnchanged := func(g Gomega) error {
				statusStateMessage, err := utils.GetWorkspaceJSONPath(
					warningOffWorkspaceName, workspaceNamespace, "{.status.stateMessage}")
				g.Expect(err).NotTo(HaveOccurred())

				if strings.Contains(statusStateMessage, customWarningMsg) {
					return fmt.Errorf("workspace was reconciled by the Warning Event, but the watch is disabled")
				}
				return nil
			}
			Consistently(verifyStateMessageUnchanged, noReconcileDuration, interval).Should(Succeed())

			//
			// NOTE: this proves the previous assertion was about the missing WATCH, and not about the
			//       controller having stopped reading Events altogether.
			//
			By("forcing a reconcile and verifying the custom Warning event is then picked up")
			cmd = exec.Command("kubectl", "annotate", "workspace", warningOffWorkspaceName,
				"-n", workspaceNamespace,
				fmt.Sprintf("e2e-force-reconcile=%d", time.Now().UnixNano()),
				"--overwrite",
			)
			_, err = utils.Run(cmd)
			Expect(err).NotTo(HaveOccurred())

			verifyCustomWarningUpdated := func(g Gomega) error {
				statusStateMessage, err := utils.GetWorkspaceJSONPath(
					warningOffWorkspaceName, workspaceNamespace, "{.status.stateMessage}")
				g.Expect(err).NotTo(HaveOccurred())

				if !strings.Contains(statusStateMessage, customWarningMsg) {
					return fmt.Errorf("expected stateMessage to contain custom warning, got: %s", statusStateMessage)
				}
				return nil
			}
			Eventually(verifyCustomWarningUpdated, timeout, interval).Should(Succeed())

			By("creating the missing secret and verifying that the workspace still recovers to Running")
			cmd = exec.Command("kubectl", "create", "secret", "generic", warningOffSecretName,
				"-n", workspaceNamespace, "--from-literal=dummy=value")
			_, err = utils.Run(cmd)
			Expect(err).NotTo(HaveOccurred())

			// Deleting the pod resets Kubelet's exponential mount backoff:
			// the StatefulSet controller immediately recreates it, and the new pod mounts
			// the now-existing secret on its first try.
			cmd = exec.Command("kubectl", "delete", "pod", podName, "-n", workspaceNamespace)
			_, err = utils.Run(cmd)
			Expect(err).NotTo(HaveOccurred())

			verifyRecoveredToRunning := func(g Gomega) error {
				statusState, err := utils.GetWorkspaceJSONPath(
					warningOffWorkspaceName, workspaceNamespace, "{.status.state}")
				g.Expect(err).NotTo(HaveOccurred())

				if statusState != string(kubefloworgv1beta1.WorkspaceStateRunning) {
					return fmt.Errorf("workspace not Running yet, state=%q", statusState)
				}
				return nil
			}
			Eventually(verifyRecoveredToRunning, timeout, interval).Should(Succeed())
		})
	})
})

// setControllerEnv sets an environment variable on the workspaces-controller Deployment and waits
// for the resulting rollout to complete. An empty value removes the variable.
//
// NOTE: `--watch-warning-events` reads its default from the `WATCH_WARNING_EVENTS` env var precisely
//
//	so that it can be flipped like this, without editing the manifests or rebuilding the image.
func setControllerEnv(name, value string) {
	envArg := fmt.Sprintf("%s=%s", name, value)
	if value == "" {
		// `kubectl set env KEY-` removes the variable
		envArg = name + "-"
	}

	cmd := exec.Command("kubectl", "set", "env",
		"deployment/"+controllerDeploymentName,
		"-n", controllerNamespace,
		envArg,
	)
	_, err := utils.Run(cmd)
	ExpectWithOffset(1, err).NotTo(HaveOccurred())

	cmd = exec.Command("kubectl", "rollout", "status",
		"deployment/"+controllerDeploymentName,
		"-n", controllerNamespace,
		fmt.Sprintf("--timeout=%s", timeout),
	)
	_, err = utils.Run(cmd)
	ExpectWithOffset(1, err).NotTo(HaveOccurred())
}
