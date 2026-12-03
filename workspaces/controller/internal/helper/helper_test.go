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

package helper

import (
	. "github.com/onsi/ginkgo/v2"
	. "github.com/onsi/gomega"

	istiov1 "istio.io/client-go/pkg/apis/networking/v1"
	appsv1 "k8s.io/api/apps/v1"
	corev1 "k8s.io/api/core/v1"
	rbacv1 "k8s.io/api/rbac/v1"
	"k8s.io/apimachinery/pkg/api/resource"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/runtime"
	"k8s.io/apimachinery/pkg/types"
	"sigs.k8s.io/controller-runtime/pkg/controller/controllerutil"

	kubefloworgv1beta1 "github.com/kubeflow/notebooks/workspaces/controller/api/v1beta1"
)

var _ = Describe("CopyServiceAccountFields", func() {

	// newServiceAccount returns a ServiceAccount with the provided labels and annotations.
	newServiceAccount := func(labels, annotations map[string]string) *corev1.ServiceAccount {
		return &corev1.ServiceAccount{
			ObjectMeta: metav1.ObjectMeta{
				Name:        "ws-my-workspace",
				Namespace:   "my-namespace",
				Labels:      labels,
				Annotations: annotations,
			},
		}
	}

	It("should preserve labels and annotations which are only on the target", func() {
		// cluster administrators and other controllers attach their own metadata to a
		// ServiceAccount (for example the cloud IAM annotations used by IRSA or GKE
		// Workload Identity), so the desired metadata is merged, not copied over
		desired := newServiceAccount(
			map[string]string{"workspaces.kubeflow.org/workspace-name": "my-workspace"},
			nil,
		)
		target := newServiceAccount(
			map[string]string{
				"workspaces.kubeflow.org/workspace-name": "my-workspace",
				"my-label":                               "my-value",
			},
			map[string]string{"eks.amazonaws.com/role-arn": "arn:aws:iam::000000000000:role/my-role"},
		)

		requireUpdate, err := CopyServiceAccountFields(desired, target)
		Expect(err).NotTo(HaveOccurred())
		Expect(requireUpdate).To(BeFalse())
		Expect(target.Labels).To(HaveKeyWithValue("my-label", "my-value"))
		Expect(target.Annotations).To(HaveKeyWithValue("eks.amazonaws.com/role-arn", "arn:aws:iam::000000000000:role/my-role"))
	})

	It("should add and overwrite the desired labels and annotations", func() {
		desired := newServiceAccount(
			map[string]string{"workspaces.kubeflow.org/workspace-name": "my-workspace"},
			map[string]string{"my-annotation": "new-value"},
		)
		target := newServiceAccount(
			map[string]string{"workspaces.kubeflow.org/workspace-name": "other-workspace"},
			map[string]string{"my-annotation": "old-value"},
		)

		requireUpdate, err := CopyServiceAccountFields(desired, target)
		Expect(err).NotTo(HaveOccurred())
		Expect(requireUpdate).To(BeTrue())
		Expect(target.Labels).To(HaveKeyWithValue("workspaces.kubeflow.org/workspace-name", "my-workspace"))
		Expect(target.Annotations).To(HaveKeyWithValue("my-annotation", "new-value"))
	})

	It("should initialize nil maps on the target", func() {
		desired := newServiceAccount(
			map[string]string{"workspaces.kubeflow.org/workspace-name": "my-workspace"},
			map[string]string{"my-annotation": "my-value"},
		)
		target := newServiceAccount(nil, nil)

		requireUpdate, err := CopyServiceAccountFields(desired, target)
		Expect(err).NotTo(HaveOccurred())
		Expect(requireUpdate).To(BeTrue())
		Expect(target.Labels).To(HaveKeyWithValue("workspaces.kubeflow.org/workspace-name", "my-workspace"))
		Expect(target.Annotations).To(HaveKeyWithValue("my-annotation", "my-value"))
	})

	Context("when the target has managedFields", func() {

		// managedFieldsEntry returns a managedFields entry for the given manager and operation,
		// owning the given raw FieldsV1 JSON.
		managedFieldsEntry := func(manager string, operation metav1.ManagedFieldsOperationType, fieldsV1 string) metav1.ManagedFieldsEntry {
			return metav1.ManagedFieldsEntry{
				Manager:    manager,
				Operation:  operation,
				APIVersion: "v1",
				FieldsType: "FieldsV1",
				FieldsV1:   metav1.NewFieldsV1(fieldsV1),
			}
		}

		It("should remove keys owned by the controller which are no longer desired", func() {
			desired := newServiceAccount(
				map[string]string{"workspaces.kubeflow.org/workspace-name": "my-workspace"},
				map[string]string{"kept-annotation": "my-value"},
			)
			target := newServiceAccount(
				map[string]string{
					"workspaces.kubeflow.org/workspace-name": "my-workspace",
					"removed-label":                          "my-value",
				},
				map[string]string{
					"kept-annotation":            "my-value",
					"eks.amazonaws.com/role-arn": "arn:aws:iam::000000000000:role/revoked-role",
				},
			)
			target.ManagedFields = []metav1.ManagedFieldsEntry{
				managedFieldsEntry(ControllerFieldOwner, metav1.ManagedFieldsOperationUpdate,
					`{"f:metadata":{"f:labels":{".":{},"f:workspaces.kubeflow.org/workspace-name":{},"f:removed-label":{}},`+
						`"f:annotations":{".":{},"f:kept-annotation":{},"f:eks.amazonaws.com/role-arn":{}}}}`),
			}

			requireUpdate, err := CopyServiceAccountFields(desired, target)
			Expect(err).NotTo(HaveOccurred())
			Expect(requireUpdate).To(BeTrue())
			Expect(target.Labels).To(Equal(map[string]string{"workspaces.kubeflow.org/workspace-name": "my-workspace"}))
			Expect(target.Annotations).To(Equal(map[string]string{"kept-annotation": "my-value"}))
		})

		It("should keep keys which are owned by another manager", func() {
			desired := newServiceAccount(nil, nil)
			target := newServiceAccount(
				map[string]string{"other-label": "other-value"},
				map[string]string{"eks.amazonaws.com/role-arn": "arn:aws:iam::000000000000:role/my-role"},
			)
			target.ManagedFields = []metav1.ManagedFieldsEntry{
				managedFieldsEntry("kubectl-edit", metav1.ManagedFieldsOperationUpdate,
					`{"f:metadata":{"f:labels":{"f:other-label":{}},"f:annotations":{"f:eks.amazonaws.com/role-arn":{}}}}`),
			}

			requireUpdate, err := CopyServiceAccountFields(desired, target)
			Expect(err).NotTo(HaveOccurred())
			Expect(requireUpdate).To(BeFalse())
			Expect(target.Labels).To(HaveKeyWithValue("other-label", "other-value"))
			Expect(target.Annotations).To(HaveKeyWithValue("eks.amazonaws.com/role-arn", "arn:aws:iam::000000000000:role/my-role"))
		})

		It("should ignore controller entries which are not `Update` operations on the main resource", func() {
			desired := newServiceAccount(nil, nil)
			target := newServiceAccount(nil, map[string]string{
				"applied-annotation":     "my-value",
				"subresource-annotation": "my-value",
			})
			appliedEntry := managedFieldsEntry(ControllerFieldOwner, metav1.ManagedFieldsOperationApply,
				`{"f:metadata":{"f:annotations":{"f:applied-annotation":{}}}}`)
			subresourceEntry := managedFieldsEntry(ControllerFieldOwner, metav1.ManagedFieldsOperationUpdate,
				`{"f:metadata":{"f:annotations":{"f:subresource-annotation":{}}}}`)
			subresourceEntry.Subresource = "status"
			target.ManagedFields = []metav1.ManagedFieldsEntry{appliedEntry, subresourceEntry}

			requireUpdate, err := CopyServiceAccountFields(desired, target)
			Expect(err).NotTo(HaveOccurred())
			Expect(requireUpdate).To(BeFalse())
			Expect(target.Annotations).To(HaveLen(2))
		})

		It("should return an error when a controller managedFields entry is malformed", func() {
			desired := newServiceAccount(nil, nil)
			target := newServiceAccount(nil, map[string]string{"my-annotation": "my-value"})
			target.ManagedFields = []metav1.ManagedFieldsEntry{
				managedFieldsEntry(ControllerFieldOwner, metav1.ManagedFieldsOperationUpdate, `{"f:metadata":`),
			}

			_, err := CopyServiceAccountFields(desired, target)
			Expect(err).To(HaveOccurred())
			Expect(target.Annotations).To(HaveKeyWithValue("my-annotation", "my-value"))
		})
	})

	It("should not require an update when the desired metadata is empty", func() {
		desired := newServiceAccount(nil, nil)
		target := newServiceAccount(map[string]string{"my-label": "my-value"}, nil)

		requireUpdate, err := CopyServiceAccountFields(desired, target)
		Expect(err).NotTo(HaveOccurred())
		Expect(requireUpdate).To(BeFalse())
		Expect(target.Labels).To(HaveKeyWithValue("my-label", "my-value"))
	})
})

var _ = Describe("CopyRoleBindingFields", func() {

	// newSubject returns a ServiceAccount subject with the provided name.
	newSubject := func(name string) rbacv1.Subject {
		return rbacv1.Subject{
			Kind:      rbacv1.ServiceAccountKind,
			Name:      name,
			Namespace: "my-namespace",
		}
	}

	// newRoleBinding returns a RoleBinding with the provided labels, ClusterRole, and subjects.
	newRoleBinding := func(labels map[string]string, clusterRoleName string, subjects ...rbacv1.Subject) *rbacv1.RoleBinding {
		return &rbacv1.RoleBinding{
			ObjectMeta: metav1.ObjectMeta{
				Name:      "ws-my-workspace-abcdef",
				Namespace: "my-namespace",
				Labels:    labels,
			},
			RoleRef: rbacv1.RoleRef{
				APIGroup: rbacv1.GroupName,
				Kind:     "ClusterRole",
				Name:     clusterRoleName,
			},
			Subjects: subjects,
		}
	}

	It("should not require an update when the desired and target match", func() {
		labels := map[string]string{"workspaces.kubeflow.org/workspace-name": "my-workspace"}
		desired := newRoleBinding(labels, "kubeflow-edit", newSubject("ws-my-workspace"))
		target := newRoleBinding(labels, "kubeflow-edit", newSubject("ws-my-workspace"))

		Expect(CopyRoleBindingFields(desired, target)).To(BeFalse())
	})

	It("should replace labels which are only on the target", func() {
		// unlike a ServiceAccount, the controller fully owns a RoleBinding it created,
		// so its metadata is replaced rather than merged
		desired := newRoleBinding(
			map[string]string{"workspaces.kubeflow.org/workspace-name": "my-workspace"},
			"kubeflow-edit",
			newSubject("ws-my-workspace"),
		)
		target := newRoleBinding(
			map[string]string{
				"workspaces.kubeflow.org/workspace-name": "my-workspace",
				"my-label":                               "my-value",
			},
			"kubeflow-edit",
			newSubject("ws-my-workspace"),
		)

		Expect(CopyRoleBindingFields(desired, target)).To(BeTrue())
		Expect(target.Labels).NotTo(HaveKey("my-label"))
		Expect(target.Labels).To(HaveKeyWithValue("workspaces.kubeflow.org/workspace-name", "my-workspace"))
	})

	It("should copy the desired subjects", func() {
		labels := map[string]string{"workspaces.kubeflow.org/workspace-name": "my-workspace"}
		desired := newRoleBinding(labels, "kubeflow-edit", newSubject("ws-my-workspace"))
		target := newRoleBinding(labels, "kubeflow-edit", newSubject("default-editor"))

		Expect(CopyRoleBindingFields(desired, target)).To(BeTrue())
		Expect(target.Subjects).To(Equal([]rbacv1.Subject{newSubject("ws-my-workspace")}))
	})

	It("should not copy the immutable roleRef", func() {
		// `roleRef` is immutable, the caller is responsible for recreating the RoleBinding
		// when it has drifted, so a differing roleRef must not be reported as an update
		labels := map[string]string{"workspaces.kubeflow.org/workspace-name": "my-workspace"}
		desired := newRoleBinding(labels, "kubeflow-edit", newSubject("ws-my-workspace"))
		target := newRoleBinding(labels, "kubeflow-view", newSubject("ws-my-workspace"))

		Expect(CopyRoleBindingFields(desired, target)).To(BeFalse())
		Expect(target.RoleRef.Name).To(Equal("kubeflow-view"))
	})
})

var _ = Describe("BuildStatefulSetApplyConfiguration", func() {

	It("should populate metadata, ownerReferences, and spec fields while omitting unset defaults", func() {
		desired := &appsv1.StatefulSet{
			ObjectMeta: metav1.ObjectMeta{
				GenerateName: "ws-my-workspace-",
				Namespace:    "my-namespace",
				Labels:       map[string]string{"workspaces.kubeflow.org/workspace-name": "my-workspace"},
				Annotations:  map[string]string{"my-annotation": "my-value"},
				OwnerReferences: []metav1.OwnerReference{
					{
						APIVersion:         kubefloworgv1beta1.GroupVersion.String(),
						Kind:               "Workspace",
						Name:               "my-workspace",
						UID:                types.UID("workspace-uid-1"),
						Controller:         new(true),
						BlockOwnerDeletion: new(true),
					},
				},
			},
			Spec: appsv1.StatefulSetSpec{
				Replicas: new(int32(1)),
				Selector: &metav1.LabelSelector{
					MatchLabels: map[string]string{"workspaces.kubeflow.org/workspace-name": "my-workspace"},
				},
				Template: corev1.PodTemplateSpec{
					ObjectMeta: metav1.ObjectMeta{
						Labels: map[string]string{"workspaces.kubeflow.org/workspace-name": "my-workspace"},
					},
					Spec: corev1.PodSpec{
						Containers: []corev1.Container{
							{
								Name:  "main",
								Image: "example/image:v1",
							},
						},
					},
				},
				UpdateStrategy: appsv1.StatefulSetUpdateStrategy{
					Type: appsv1.OnDeleteStatefulSetStrategyType,
				},
			},
		}

		ac, err := BuildStatefulSetApplyConfiguration(desired, "ws-my-workspace-abcde")
		Expect(err).NotTo(HaveOccurred())
		Expect(ac.APIVersion).To(HaveValue(Equal("apps/v1")))
		Expect(ac.Kind).To(HaveValue(Equal("StatefulSet")))
		Expect(ac.Name).To(HaveValue(Equal("ws-my-workspace-abcde")))
		Expect(ac.Namespace).To(HaveValue(Equal("my-namespace")))
		Expect(ac.GenerateName).To(BeNil())
		Expect(ac.Labels).To(Equal(map[string]string{"workspaces.kubeflow.org/workspace-name": "my-workspace"}))
		Expect(ac.Annotations).To(Equal(map[string]string{"my-annotation": "my-value"}))
		Expect(ac.OwnerReferences).To(HaveLen(1))
		Expect(ac.OwnerReferences[0].UID).To(HaveValue(Equal(types.UID("workspace-uid-1"))))
		Expect(ac.OwnerReferences[0].Controller).To(HaveValue(BeTrue()))
		Expect(ac.OwnerReferences[0].BlockOwnerDeletion).To(HaveValue(BeTrue()))

		Expect(ac.Spec).NotTo(BeNil())
		Expect(ac.Spec.Replicas).To(HaveValue(Equal(int32(1))))
		Expect(ac.Spec.ServiceName).To(BeNil())
		Expect(ac.Spec.Template).NotTo(BeNil())
		Expect(ac.Spec.Template.CreationTimestamp).To(BeNil())
		Expect(ac.Spec.Template.Spec).NotTo(BeNil())
		Expect(ac.Spec.Template.Spec.DNSPolicy).To(BeNil())
		Expect(ac.Spec.Template.Spec.RestartPolicy).To(BeNil())
		Expect(ac.Spec.Template.Spec.SchedulerName).To(BeNil())
		Expect(ac.Spec.Template.Spec.TerminationGracePeriodSeconds).To(BeNil())
		Expect(ac.Spec.Template.Spec.InitContainers).To(BeEmpty())
		Expect(ac.Spec.Template.Spec.Containers).To(HaveLen(1))
		Expect(ac.Spec.Template.Spec.Containers[0].Name).To(HaveValue(Equal("main")))
		Expect(ac.Spec.Template.Spec.Containers[0].Image).To(HaveValue(Equal("example/image:v1")))
		Expect(ac.Spec.Template.Spec.Containers[0].Resources).To(BeNil())
		Expect(ac.Spec.Template.Spec.Containers[0].TerminationMessagePath).To(BeNil())
		Expect(ac.Spec.Template.Spec.Containers[0].TerminationMessagePolicy).To(BeNil())
	})

	It("should preserve explicitly set container resources and zero replicas", func() {
		desired := &appsv1.StatefulSet{
			ObjectMeta: metav1.ObjectMeta{
				Namespace: "my-namespace",
			},
			Spec: appsv1.StatefulSetSpec{
				Replicas: new(int32(0)),
				Template: corev1.PodTemplateSpec{
					Spec: corev1.PodSpec{
						Containers: []corev1.Container{
							{
								Name:  "main",
								Image: "example/image:v1",
								Resources: corev1.ResourceRequirements{
									Requests: corev1.ResourceList{
										corev1.ResourceCPU: resource.MustParse("500m"),
									},
								},
							},
						},
					},
				},
			},
		}

		ac, err := BuildStatefulSetApplyConfiguration(desired, "ws-my-workspace-abcde")
		Expect(err).NotTo(HaveOccurred())
		Expect(ac.Spec.Replicas).To(HaveValue(Equal(int32(0))))
		Expect(ac.Spec.Template.Spec.Containers).To(HaveLen(1))
		Expect(ac.Spec.Template.Spec.Containers[0].Resources).NotTo(BeNil())
		Expect(*ac.Spec.Template.Spec.Containers[0].Resources.Requests).To(HaveKeyWithValue(corev1.ResourceCPU, resource.MustParse("500m")))
	})
})

var _ = Describe("ReplaceWorkspaceAsController", func() {
	var (
		scheme *runtime.Scheme
	)

	BeforeEach(func() {
		scheme = runtime.NewScheme()
		Expect(kubefloworgv1beta1.AddToScheme(scheme)).To(Succeed())
		Expect(corev1.AddToScheme(scheme)).To(Succeed())
		Expect(appsv1.AddToScheme(scheme)).To(Succeed())
		Expect(istiov1.AddToScheme(scheme)).To(Succeed())
	})

	newWorkspace := func(name, uid string) *kubefloworgv1beta1.Workspace {
		return &kubefloworgv1beta1.Workspace{
			ObjectMeta: metav1.ObjectMeta{
				Name:      name,
				Namespace: "default",
				UID:       types.UID(uid),
			},
		}
	}

	It("should correctly replace controller reference from one Workspace to another (re-adoption) on StatefulSet", func() {
		wsOld := newWorkspace("ws-old", "old-uid")
		wsNew := newWorkspace("ws-new", "new-uid")

		sts := &appsv1.StatefulSet{
			ObjectMeta: metav1.ObjectMeta{
				Name:      "ws-my-workspace-sts",
				Namespace: "default",
			},
		}
		Expect(controllerutil.SetControllerReference(wsOld, sts, scheme)).To(Succeed())
		Expect(metav1.IsControlledBy(sts, wsOld)).To(BeTrue())

		// Attach an extra non-controller owner reference to ensure it is preserved
		nonControllerRef := metav1.OwnerReference{
			APIVersion: "kubeflow.org/v1beta1",
			Kind:       "WorkspaceKind",
			Name:       "jupyterlab",
			UID:        "kind-uid",
		}
		sts.SetOwnerReferences(append(sts.GetOwnerReferences(), nonControllerRef))

		replaced, err := ReplaceWorkspaceAsController(sts, wsNew, scheme)
		Expect(err).NotTo(HaveOccurred())
		Expect(replaced).To(BeTrue())

		Expect(metav1.IsControlledBy(sts, wsNew)).To(BeTrue())
		Expect(metav1.IsControlledBy(sts, wsOld)).To(BeFalse())

		ownerRefs := sts.GetOwnerReferences()
		Expect(ownerRefs).To(HaveLen(2))

		// Check new controller reference
		ctrlRef := metav1.GetControllerOf(sts)
		Expect(ctrlRef).NotTo(BeNil())
		Expect(ctrlRef.UID).To(Equal(types.UID("new-uid")))
		Expect(ctrlRef.Name).To(Equal("ws-new"))
		Expect(ctrlRef.Kind).To(Equal("Workspace"))

		// Check non-controller reference was preserved
		var foundNonCtrl bool
		for _, ref := range ownerRefs {
			if ref.UID == "kind-uid" {
				foundNonCtrl = true
				Expect(ref.Controller).To(BeNil())
			}
		}
		Expect(foundNonCtrl).To(BeTrue())
	})

	It("should correctly replace controller reference when StatefulSet is owned by a Workspace with an older API version", func() {
		wsNew := newWorkspace("my-workspace", "new-uid")

		isController := true
		blockOwnerDeletion := true
		sts := &appsv1.StatefulSet{
			ObjectMeta: metav1.ObjectMeta{
				Name:      "ws-my-workspace-sts",
				Namespace: "default",
				OwnerReferences: []metav1.OwnerReference{
					{
						APIVersion:         "kubeflow.org/v1alpha1",
						Kind:               "Workspace",
						Name:               "my-workspace",
						UID:                types.UID("old-uid"),
						Controller:         &isController,
						BlockOwnerDeletion: &blockOwnerDeletion,
					},
				},
			},
		}

		replaced, err := ReplaceWorkspaceAsController(sts, wsNew, scheme)
		Expect(err).NotTo(HaveOccurred())
		Expect(replaced).To(BeTrue())

		Expect(metav1.IsControlledBy(sts, wsNew)).To(BeTrue())
		ctrlRef := metav1.GetControllerOf(sts)
		Expect(ctrlRef).NotTo(BeNil())
		Expect(ctrlRef.APIVersion).To(Equal(kubefloworgv1beta1.GroupVersion.String()))
		Expect(ctrlRef.UID).To(Equal(types.UID("new-uid")))
		Expect(ctrlRef.Kind).To(Equal("Workspace"))
		Expect(ctrlRef.Name).To(Equal("my-workspace"))
	})

	It("should correctly replace controller reference from one Workspace to another on Service", func() {
		wsOld := newWorkspace("my-workspace", "old-uid")
		wsNew := newWorkspace("my-workspace", "new-uid")

		svc := &corev1.Service{
			ObjectMeta: metav1.ObjectMeta{
				Name:      "ws-my-workspace-svc",
				Namespace: "default",
			},
		}
		Expect(controllerutil.SetControllerReference(wsOld, svc, scheme)).To(Succeed())
		Expect(metav1.IsControlledBy(svc, wsOld)).To(BeTrue())

		replaced, err := ReplaceWorkspaceAsController(svc, wsNew, scheme)
		Expect(err).NotTo(HaveOccurred())
		Expect(replaced).To(BeTrue())

		Expect(metav1.IsControlledBy(svc, wsNew)).To(BeTrue())
		Expect(metav1.IsControlledBy(svc, wsOld)).To(BeFalse())
		ctrlRef := metav1.GetControllerOf(svc)
		Expect(ctrlRef).NotTo(BeNil())
		Expect(ctrlRef.UID).To(Equal(types.UID("new-uid")))
	})

	It("should correctly replace controller reference from one Workspace to another on VirtualService", func() {
		wsOld := newWorkspace("my-workspace", "old-uid")
		wsNew := newWorkspace("my-workspace", "new-uid")

		vs := &istiov1.VirtualService{
			ObjectMeta: metav1.ObjectMeta{
				Name:      "ws-my-workspace-vs",
				Namespace: "default",
			},
		}
		Expect(controllerutil.SetControllerReference(wsOld, vs, scheme)).To(Succeed())
		Expect(metav1.IsControlledBy(vs, wsOld)).To(BeTrue())

		replaced, err := ReplaceWorkspaceAsController(vs, wsNew, scheme)
		Expect(err).NotTo(HaveOccurred())
		Expect(replaced).To(BeTrue())

		Expect(metav1.IsControlledBy(vs, wsNew)).To(BeTrue())
		Expect(metav1.IsControlledBy(vs, wsOld)).To(BeFalse())
		ctrlRef := metav1.GetControllerOf(vs)
		Expect(ctrlRef).NotTo(BeNil())
		Expect(ctrlRef.UID).To(Equal(types.UID("new-uid")))
	})

	It("should be a no-op when the resource is already controlled by the target Workspace", func() {
		ws := newWorkspace("my-workspace", "ws-uid")
		svc := &corev1.Service{
			ObjectMeta: metav1.ObjectMeta{
				Name:      "ws-my-workspace-svc",
				Namespace: "default",
			},
		}
		Expect(controllerutil.SetControllerReference(ws, svc, scheme)).To(Succeed())
		originalOwnerRefs := svc.GetOwnerReferences()

		replaced, err := ReplaceWorkspaceAsController(svc, ws, scheme)
		Expect(err).NotTo(HaveOccurred())
		Expect(replaced).To(BeFalse())
		Expect(svc.GetOwnerReferences()).To(Equal(originalOwnerRefs))
	})

	It("should return an error when the resource is controlled by a non-Workspace resource", func() {
		ws := newWorkspace("my-workspace", "ws-uid")
		isController := true
		svc := &corev1.Service{
			ObjectMeta: metav1.ObjectMeta{
				Name:      "ws-my-workspace-svc",
				Namespace: "default",
				OwnerReferences: []metav1.OwnerReference{
					{
						APIVersion: "apps/v1",
						Kind:       "StatefulSet",
						Name:       "parent-sts",
						UID:        "sts-uid",
						Controller: &isController,
					},
				},
			},
		}

		replaced, err := ReplaceWorkspaceAsController(svc, ws, scheme)
		Expect(err).To(HaveOccurred())
		Expect(replaced).To(BeFalse())
		Expect(err.Error()).To(ContainSubstring("which is not a Workspace"))
		Expect(metav1.IsControlledBy(svc, ws)).To(BeFalse())
		ctrlRef := metav1.GetControllerOf(svc)
		Expect(ctrlRef).NotTo(BeNil())
		Expect(ctrlRef.Kind).To(Equal("StatefulSet"))
	})

	It("should return an error when the resource is controlled by an owner with empty APIVersion", func() {
		ws := newWorkspace("my-workspace", "ws-uid")
		isController := true
		svc := &corev1.Service{
			ObjectMeta: metav1.ObjectMeta{
				Name:      "ws-my-workspace-svc",
				Namespace: "default",
				OwnerReferences: []metav1.OwnerReference{
					{
						APIVersion: "",
						Kind:       "Workspace",
						Name:       "unverifiable-ws",
						UID:        "ws-uid-2",
						Controller: &isController,
					},
				},
			},
		}

		replaced, err := ReplaceWorkspaceAsController(svc, ws, scheme)
		Expect(err).To(HaveOccurred())
		Expect(replaced).To(BeFalse())
		Expect(err.Error()).To(ContainSubstring("which is not a Workspace"))
		Expect(metav1.IsControlledBy(svc, ws)).To(BeFalse())
	})

	It("should successfully set controller reference when the resource has no controller reference", func() {
		ws := newWorkspace("my-workspace", "ws-uid")
		svc := &corev1.Service{
			ObjectMeta: metav1.ObjectMeta{
				Name:      "ws-my-workspace-svc",
				Namespace: "default",
			},
		}

		replaced, err := ReplaceWorkspaceAsController(svc, ws, scheme)
		Expect(err).NotTo(HaveOccurred())
		Expect(replaced).To(BeTrue())
		Expect(metav1.IsControlledBy(svc, ws)).To(BeTrue())
	})
})
