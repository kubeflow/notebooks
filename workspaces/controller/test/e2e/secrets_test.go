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
	"regexp"
	"strings"

	"github.com/kubeflow/notebooks/workspaces/controller/test/utils"

	. "github.com/onsi/ginkgo/v2"
	. "github.com/onsi/gomega"

	kubefloworgv1beta1 "github.com/kubeflow/notebooks/workspaces/controller/api/v1beta1"
)

const (
	// secrets test configs
	secretsWorkspaceKindName = "jupyterlab-secrets"

	// the sample Workspace mounts its Secret here
	//  - see manifests/kustomize/samples/jupyterlab_v1beta1_workspace.yaml
	sampleSecretName      = "workspace-secret"
	sampleSecretMountPath = "/secrets/my-secret"

	// the name of the main container in every Workspace Pod
	mainContainerName = "main"
)

// secretScenario describes one row of the table-driven secrets test.
type secretScenario struct {
	// name of the Workspace, and the prefix of the Secret it mounts
	//  - must be unique per entry, so that entries never share resources
	workspaceName string

	// if true, the Secret exists before the Workspace is created
	secretExistsAtCreate bool

	// if true, the Workspace is paused, the Secret is deleted, and the Workspace is resumed
	secretDeletedBeforeResume bool

	// the state the Workspace must end up in
	expectedState kubefloworgv1beta1.WorkspaceState

	// a regular expression the stateMessage must match (only checked for the Error state)
	expectedMessageRegex string
}

// registerSecretsTests adds the Secrets tests to the enclosing Describe.
//
// NOTE: this is a function (and not a top-level Describe) because the controller is deployed
//
//	in the BeforeAll of the "controller" Describe, so these tests must live inside it.
func registerSecretsTests() {
	Context("Secrets", func() {

		const secretKey = "key1"
		const secretValue = "value1"

		// secretNameFor returns the name of the Secret mounted by the given Workspace
		secretNameFor := func(wsName string) string {
			return wsName + "-secret"
		}

		BeforeAll(func() {
			By("creating a WorkspaceKind for the secrets tests")
			kindYAML, err := utils.RenderActivityWorkspaceKind(
				filepath.Join(projectDir, "manifests/kustomize/samples/jupyterlab_v1beta1_workspacekind.yaml"),
				secretsWorkspaceKindName,
			)
			Expect(err).NotTo(HaveOccurred())

			applyKind := func() error {
				cmd := exec.Command("kubectl", "apply", "-f", "-")
				cmd.Stdin = strings.NewReader(kindYAML)
				_, err := utils.Run(cmd)
				return err
			}
			Eventually(applyKind, timeout, interval).Should(Succeed())
		})

		AfterAll(func() {
			By("deleting the secrets WorkspaceKind")
			cmd := exec.Command("kubectl", "delete", "workspacekind", secretsWorkspaceKindName,
				"--ignore-not-found=true",
			)
			_, _ = utils.Run(cmd)
		})

		DescribeTable("mounting a Secret on a Workspace",
			func(sc secretScenario) {
				secretName := secretNameFor(sc.workspaceName)

				// always clean up, even if an assertion below fails
				DeferCleanup(func() {
					cmd := exec.Command("kubectl", "delete", "workspace", sc.workspaceName,
						"-n", workspaceNamespace, "--ignore-not-found=true", "--wait",
						fmt.Sprintf("--timeout=%s", timeout),
					)
					_, _ = utils.Run(cmd)

					cmd = exec.Command("kubectl", "delete", "secret", secretName,
						"-n", workspaceNamespace, "--ignore-not-found=true",
					)
					_, _ = utils.Run(cmd)
				})

				if sc.secretExistsAtCreate {
					By("creating the Secret")
					cmd := exec.Command("kubectl", "create", "secret", "generic", secretName,
						"-n", workspaceNamespace,
						fmt.Sprintf("--from-literal=%s=%s", secretKey, secretValue),
					)
					_, err := utils.Run(cmd)
					Expect(err).NotTo(HaveOccurred())
				}

				By("creating a Workspace that mounts the Secret")
				workspaceYAML, err := utils.RenderActivityWorkspace(
					filepath.Join(projectDir, "manifests/kustomize/samples/jupyterlab_v1beta1_workspace.yaml"),
					sc.workspaceName,
					secretsWorkspaceKindName,
				)
				Expect(err).NotTo(HaveOccurred())
				workspaceYAML = strings.Replace(workspaceYAML, sampleSecretName, secretName, 1)

				applyWorkspace := func() error {
					cmd := exec.Command("kubectl", "apply", "-f", "-", "-n", workspaceNamespace)
					cmd.Stdin = strings.NewReader(workspaceYAML)
					_, err := utils.Run(cmd)
					return err
				}
				Eventually(applyWorkspace, timeout, interval).Should(Succeed())

				// verifyState returns an error (so that Eventually retries) until the Workspace
				// reaches the expected state, and then checks the stateMessage
				verifyState := func(expected kubefloworgv1beta1.WorkspaceState, messageRegex string) func(g Gomega) {
					return func(g Gomega) {
						state, err := utils.GetWorkspaceJSONPath(
							sc.workspaceName, workspaceNamespace, "{.status.state}")
						g.Expect(err).NotTo(HaveOccurred())
						message, err := utils.GetWorkspaceJSONPath(
							sc.workspaceName, workspaceNamespace, "{.status.stateMessage}")
						g.Expect(err).NotTo(HaveOccurred())

						g.Expect(state).To(Equal(string(expected)),
							"workspace in state %q with message: %s", state, message)
						if messageRegex != "" {
							g.Expect(message).To(MatchRegexp(messageRegex))
						}
					}
				}

				if sc.secretDeletedBeforeResume {
					By("waiting for the Workspace to be Running with the Secret mounted")
					Eventually(verifyState(kubefloworgv1beta1.WorkspaceStateRunning, ""), timeout, interval).
						Should(Succeed())

					By("pausing the Workspace")
					patchPaused := func(paused bool) {
						cmd := exec.Command("kubectl", "patch", "workspace", sc.workspaceName,
							"-n", workspaceNamespace, "--type=merge",
							"-p", fmt.Sprintf(`{"spec":{"paused":%t}}`, paused),
						)
						_, err := utils.Run(cmd)
						Expect(err).NotTo(HaveOccurred())
					}
					patchPaused(true)
					Eventually(verifyState(kubefloworgv1beta1.WorkspaceStatePaused, ""), timeout, interval).
						Should(Succeed())

					By("deleting the Secret while the Workspace is paused")
					cmd := exec.Command("kubectl", "delete", "secret", secretName,
						"-n", workspaceNamespace,
					)
					_, err := utils.Run(cmd)
					Expect(err).NotTo(HaveOccurred())

					By("resuming the Workspace")
					patchPaused(false)
				}

				By(fmt.Sprintf("waiting for the Workspace to reach the %q state", sc.expectedState))
				Eventually(verifyState(sc.expectedState, sc.expectedMessageRegex), timeout, interval).
					Should(Succeed())

				if sc.expectedState == kubefloworgv1beta1.WorkspaceStateRunning {
					By("verifying the Secret contents are readable inside the container")
					verifySecretFile := func(g Gomega) {
						podName, err := utils.GetWorkspaceJSONPath(
							sc.workspaceName, workspaceNamespace, "{.status.podTemplatePod.name}")
						g.Expect(err).NotTo(HaveOccurred())
						g.Expect(podName).NotTo(BeEmpty())

						cmd := exec.Command("kubectl", "exec", podName,
							"-n", workspaceNamespace, "-c", mainContainerName, "--",
							"cat", sampleSecretMountPath+"/"+secretKey,
						)
						out, err := utils.Run(cmd)
						g.Expect(err).NotTo(HaveOccurred())
						g.Expect(out).To(Equal(secretValue))
					}
					Eventually(verifySecretFile, timeout, interval).Should(Succeed())

					By("verifying the Workspace stays Running")
					Consistently(verifyState(kubefloworgv1beta1.WorkspaceStateRunning, ""), duration, interval).
						Should(Succeed())
				} else {
					By("verifying the Workspace stays in the Error state until the Secret exists")
					Consistently(verifyState(sc.expectedState, sc.expectedMessageRegex), duration, interval).
						Should(Succeed())
				}
			},

			// happy path
			Entry("mounts an existing Secret and exposes its keys as files",
				secretScenario{
					workspaceName:        "ws-secret-valid",
					secretExistsAtCreate: true,
					expectedState:        kubefloworgv1beta1.WorkspaceStateRunning,
				}),

			// error cases
			//  - the kubelet reports the failed mount as a Warning Event on the Pod, which the
			//    controller copies into `status.stateMessage`
			Entry("reports an Error when the Secret does not exist",
				secretScenario{
					workspaceName:        "ws-secret-missing",
					secretExistsAtCreate: false,
					expectedState:        kubefloworgv1beta1.WorkspaceStateError,
					expectedMessageRegex: `Workspace Pod has warning event:.*` +
						regexp.QuoteMeta("ws-secret-missing-secret") + `.*not found`,
				}),
			Entry("reports an Error when the Secret is deleted and the Workspace is resumed",
				secretScenario{
					workspaceName:             "ws-secret-deleted",
					secretExistsAtCreate:      true,
					secretDeletedBeforeResume: true,
					expectedState:             kubefloworgv1beta1.WorkspaceStateError,
					expectedMessageRegex: `Workspace Pod has warning event:.*` +
						regexp.QuoteMeta("ws-secret-deleted-secret") + `.*not found`,
				}),
		)
	})
}
