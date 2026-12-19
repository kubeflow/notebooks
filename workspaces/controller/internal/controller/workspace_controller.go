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

package controller

import (
	"context"
	"fmt"
	"maps"
	"strings"
	"time"

	"github.com/go-logr/logr"
	networkingv1 "istio.io/api/networking/v1"
	istiov1 "istio.io/client-go/pkg/apis/networking/v1"
	appsv1 "k8s.io/api/apps/v1"
	corev1 "k8s.io/api/core/v1"
	rbacv1 "k8s.io/api/rbac/v1"
	"k8s.io/apimachinery/pkg/api/equality"
	apierrors "k8s.io/apimachinery/pkg/api/errors"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/fields"
	"k8s.io/apimachinery/pkg/labels"
	"k8s.io/apimachinery/pkg/runtime"
	"k8s.io/apimachinery/pkg/types"
	"k8s.io/apimachinery/pkg/util/intstr"
	utilrand "k8s.io/apimachinery/pkg/util/rand"
	"k8s.io/utils/ptr"
	ctrl "sigs.k8s.io/controller-runtime"
	"sigs.k8s.io/controller-runtime/pkg/builder"
	"sigs.k8s.io/controller-runtime/pkg/client"
	"sigs.k8s.io/controller-runtime/pkg/controller"
	"sigs.k8s.io/controller-runtime/pkg/controller/controllerutil"
	"sigs.k8s.io/controller-runtime/pkg/event"
	"sigs.k8s.io/controller-runtime/pkg/handler"
	"sigs.k8s.io/controller-runtime/pkg/log"
	"sigs.k8s.io/controller-runtime/pkg/predicate"
	"sigs.k8s.io/controller-runtime/pkg/reconcile"

	kubefloworgv1beta1 "github.com/kubeflow/notebooks/workspaces/controller/api/v1beta1"
	"github.com/kubeflow/notebooks/workspaces/controller/internal/config"
	"github.com/kubeflow/notebooks/workspaces/controller/internal/helper"
)

const (
	// resource kinds
	kindPod         = "Pod"
	kindStatefulSet = "StatefulSet"

	// label keys
	workspaceNameLabel     = "workspaces.kubeflow.org/workspace-name"
	workspaceSelectorLabel = "statefulset"

	// pod template constants
	workspacePodTemplateContainerName = "main"

	// lengths for resource names
	generateNameSuffixLength    = 6
	maxServiceNameLength        = 63
	maxVirtualServiceNameLength = 63
	maxStatefulSetNameLength    = 52  // https://github.com/kubernetes/kubernetes/issues/64023
	maxServiceAccountNameLength = 253 // RFC 1123 subdomain
	maxRoleBindingNameLength    = 253 // "path segment name", more permissive than RFC 1123 subdomain

	// workspace connection path template
	workspaceConnectPathTemplate = "/workspace/connect/%s/%s/%s/"

	// state message formats for Workspace status
	stateMsgErrorUnknownWorkspaceKind      = "Workspace references unknown WorkspaceKind: %s"
	stateMsgErrorInvalidImageConfig        = "Workspace has invalid imageConfig: %s"
	stateMsgErrorInvalidPodConfig          = "Workspace has invalid podConfig: %s"
	stateMsgErrorGenFailureWorkspaceStatus = "Failed to generate Workspace status with error: %s"
	stateMsgErrorGenFailureStatefulSet     = "Failed to generate StatefulSet with error: %s"
	stateMsgErrorGenFailureService         = "Failed to generate Service with error: %s"
	stateMsgErrorGenFailureVirtualService  = "Failed to generate VirtualService with error: %s"
	stateMsgErrorCreateServiceAccount      = "Failed to create ServiceAccount: %s"
	stateMsgErrorUpdateServiceAccount      = "Failed to update ServiceAccount %s: %s"
	stateMsgErrorCreateRoleBinding         = "Failed to create RoleBinding: %s"
	stateMsgErrorUpdateRoleBinding         = "Failed to update RoleBinding %s: %s"
	stateMsgErrorDeleteRoleBinding         = "Failed to delete RoleBinding %s: %s"
	stateMsgErrorCreateService             = "Failed to create Service: %s"
	stateMsgErrorUpdateService             = "Failed to update Service %s: %s"
	stateMsgErrorCreateStatefulSet         = "Failed to create StatefulSet: %s"
	stateMsgErrorUpdateStatefulSet         = "Failed to update StatefulSet %s: %s"
	stateMsgErrorDeletePod                 = "Failed to delete Pod %s: %s"
	stateMsgErrorCreateVirtualService      = "Failed to create VirtualService: %s"
	stateMsgErrorUpdateVirtualService      = "Failed to update VirtualService %s: %s"
	stateMsgErrorMultipleStatefulSets      = "Workspace owns multiple StatefulSets: %s"
	stateMsgErrorMultipleServices          = "Workspace owns multiple Services: %s"
	stateMsgErrorMultipleServiceAccounts   = "Workspace owns multiple ServiceAccounts: %s"
	stateMsgErrorMultipleVirtualServices   = "Workspace owns multiple VirtualServices: %s"
	stateMsgErrorStatefulSetWarningEvent   = "Workspace StatefulSet has warning event: %s"
	stateMsgErrorPodFailedPhase            = "Workspace Pod in failed phase"
	stateMsgErrorPodUnschedulable          = "Workspace Pod is unschedulable: %s"
	stateMsgErrorPodSchedulingGate         = "Workspace Pod is waiting for scheduling gate: %s"
	stateMsgErrorPodSchedulerError         = "Workspace Pod has scheduler error: %s"
	stateMsgErrorPodWarningEvent           = "Workspace Pod has warning event: %s"
	stateMsgErrorPodNotOwnedByStatefulSet  = "Workspace Pod %s is not owned by the Workspace StatefulSet %s"
	stateMsgErrorContainerCrashLoopBackOff = "Workspace Container is not running (CrashLoopBackOff): %s"
	stateMsgErrorContainerImagePullBackOff = "Workspace Container is not running (ImagePullBackOff): %s"
	stateMsgPaused                         = "Workspace is paused"
	stateMsgPendingPodPending              = "Workspace is pending: Pod is pending"
	stateMsgPendingPodRunningNotReady      = "Workspace is pending: Pod is running but not ready: %s"
	stateMsgPendingStatefulSetReconcile    = "Workspace is pending: Waiting for Kubernetes to reconcile StatefulSet"
	stateMsgPendingPodCreate               = "Workspace is pending: Waiting for Pod to be created"
	stateMsgPendingPodUpdate               = "Workspace is pending: Waiting for Pod to be updated"
	stateMsgRunning                        = "Workspace is running"
	stateMsgTerminating                    = "Workspace is terminating"
	stateMsgUnknown                        = "Workspace is in an unknown state"
)

// WorkspaceReconciler reconciles a Workspace object
type WorkspaceReconciler struct {
	client.Client
	Scheme *runtime.Scheme
	Config *config.EnvConfig

	// PodExecutor executes activity probe scripts inside Workspace Pods.
	// If nil, podExec probes fail with a failure probe result indicating exec is not configured.
	PodExecutor helper.PodExecutor
}

// +kubebuilder:rbac:groups=kubeflow.org,resources=workspaces,verbs=create;delete;get;list;patch;update;watch
// +kubebuilder:rbac:groups=kubeflow.org,resources=workspaces/status,verbs=get;update;patch
// +kubebuilder:rbac:groups=kubeflow.org,resources=workspaces/finalizers,verbs=update
// +kubebuilder:rbac:groups=kubeflow.org,resources=workspacekinds,verbs=get;list;watch
// +kubebuilder:rbac:groups=kubeflow.org,resources=workspacekinds/finalizers,verbs=update
// +kubebuilder:rbac:groups=apps,resources=statefulsets,verbs=create;delete;get;list;patch;update;watch
// +kubebuilder:rbac:groups=core,resources=events,verbs=get;list;watch
// +kubebuilder:rbac:groups=core,resources=configmaps,verbs=get;list;watch
// +kubebuilder:rbac:groups=core,resources=namespaces,verbs=get;list;watch
// +kubebuilder:rbac:groups=core,resources=pods,verbs=delete;get;list;watch
// +kubebuilder:rbac:groups=core,resources=pods/exec,verbs=create
// +kubebuilder:rbac:groups=core,resources=services,verbs=create;delete;get;list;patch;update;watch
// +kubebuilder:rbac:groups=core,resources=serviceaccounts,verbs=create;delete;get;list;patch;update;watch
// +kubebuilder:rbac:groups=networking.istio.io,resources=virtualservices,verbs=create;delete;get;list;patch;update;watch
// +kubebuilder:rbac:groups=rbac.authorization.k8s.io,resources=rolebindings,verbs=create;delete;get;list;patch;update;watch
//
// NOTE: "bind" is an intentional privilege grant. Kubernetes refuses to create a RoleBinding unless
//       the creator holds every permission in the referenced role or holds "bind" on it, and the
//       controller has to bind arbitrary administrator-chosen ClusterRoles from the WorkspaceKind.
//       https://github.com/kubernetes/kubernetes/blob/v1.34.0/pkg/registry/rbac/rolebinding/policybased/storage.go
//
// +kubebuilder:rbac:groups=rbac.authorization.k8s.io,resources=clusterroles,verbs=bind

func (r *WorkspaceReconciler) Reconcile(ctx context.Context, req ctrl.Request) (ctrl.Result, error) { //nolint:gocyclo
	log := log.FromContext(ctx)
	log.V(2).Info("reconciling Workspace")

	// fetch the Workspace
	workspace := &kubefloworgv1beta1.Workspace{}
	if err := r.Get(ctx, req.NamespacedName, workspace); err != nil {
		if client.IgnoreNotFound(err) == nil {
			// Request object not found, could have been deleted after reconcile request.
			// Owned objects are automatically garbage collected.
			// For additional cleanup logic use finalizers.
			// Return and don't requeue.
			return ctrl.Result{}, nil
		}
		log.Error(err, "unable to get Workspace", "workspace", req.NamespacedName)
		return ctrl.Result{}, err
	}
	if !workspace.GetDeletionTimestamp().IsZero() {
		log.V(2).Info("Workspace is being deleted")
		return ctrl.Result{}, nil
	}

	// snapshot the Workspace as fetched, so the activityProbe logic can issue a minimal
	// `spec.paused` patch (via client.MergeFrom) instead of a full-object update.
	originalWorkspace := workspace.DeepCopy()

	// copy the current Workspace status, so we can avoid unnecessary updates if the status hasn't changed
	// NOTE: we dereference the DeepCopy of the status field because status fields are NOT pointers,
	//       so otherwise the `equality.Semantic.DeepEqual` will always return false.
	currentStatus := *workspace.Status.DeepCopy()

	// fetch the WorkspaceKind
	workspaceKindName := workspace.Spec.Kind
	log = log.WithValues("workspaceKind", workspaceKindName)
	workspaceKind := &kubefloworgv1beta1.WorkspaceKind{}
	if err := r.Get(ctx, client.ObjectKey{Name: workspaceKindName}, workspaceKind); err != nil {
		if apierrors.IsNotFound(err) {
			log.V(0).Info("Workspace references unknown WorkspaceKind")
			return r.updateWorkspaceState(ctx, log, workspace,
				kubefloworgv1beta1.WorkspaceStateError,
				fmt.Sprintf(stateMsgErrorUnknownWorkspaceKind, workspaceKindName),
			)
		}
		log.Error(err, "unable to get WorkspaceKind for Workspace", "workspaceKind", workspaceKindName)
		return ctrl.Result{}, err
	}

	// add finalizer to WorkspaceKind
	// NOTE: finalizers can only be added to non-deleted objects
	if workspaceKind.GetDeletionTimestamp().IsZero() {
		if !controllerutil.ContainsFinalizer(workspaceKind, WorkspaceKindFinalizer) {
			controllerutil.AddFinalizer(workspaceKind, WorkspaceKindFinalizer)
			if err := r.Update(ctx, workspaceKind); err != nil {
				if apierrors.IsConflict(err) {
					log.V(2).Info("update conflict while adding finalizer to WorkspaceKind, will requeue", "workspaceKind", workspaceKind.Name, "error", err.Error())
					return ctrl.Result{RequeueAfter: 1}, nil
				}
				log.Error(err, "unable to add finalizer to WorkspaceKind")
				return ctrl.Result{}, err
			}
		}
	}

	// a restart pending means at least one current config is different from its desired config
	// NOTE: we initialize this to false and only set it to true if we find a difference
	workspace.Status.PendingRestart = false

	// get the current and desired (after redirects) imageConfig
	currentImageConfig, desiredImageConfig, imageConfigRedirectChain, err := getImageConfig(workspace, workspaceKind)
	if err != nil {
		log.V(0).Info("failed to get imageConfig for Workspace", "error", err.Error())
		return r.updateWorkspaceState(ctx, log, workspace,
			kubefloworgv1beta1.WorkspaceStateError,
			fmt.Sprintf(stateMsgErrorInvalidImageConfig, err.Error()),
		)
	}
	if desiredImageConfig != nil {
		workspace.Status.PendingRestart = true
		workspace.Status.PodTemplateOptions.ImageConfig.Desired = desiredImageConfig.Id
		workspace.Status.PodTemplateOptions.ImageConfig.RedirectChain = imageConfigRedirectChain
	} else {
		workspace.Status.PodTemplateOptions.ImageConfig.Desired = currentImageConfig.Id
		workspace.Status.PodTemplateOptions.ImageConfig.RedirectChain = nil
	}

	// get the current and desired (after redirects) podConfig
	currentPodConfig, desiredPodConfig, podConfigRedirectChain, err := getPodConfig(workspace, workspaceKind)
	if err != nil {
		log.V(0).Info("failed to get podConfig for Workspace", "error", err.Error())
		return r.updateWorkspaceState(ctx, log, workspace,
			kubefloworgv1beta1.WorkspaceStateError,
			fmt.Sprintf(stateMsgErrorInvalidPodConfig, err.Error()),
		)
	}
	if desiredPodConfig != nil {
		workspace.Status.PendingRestart = true
		workspace.Status.PodTemplateOptions.PodConfig.Desired = desiredPodConfig.Id
		workspace.Status.PodTemplateOptions.PodConfig.RedirectChain = podConfigRedirectChain
	} else {
		workspace.Status.PodTemplateOptions.PodConfig.Desired = currentPodConfig.Id
		workspace.Status.PodTemplateOptions.PodConfig.RedirectChain = nil
	}

	// generate ServiceAccount
	// NOTE: this is reconciled before the StatefulSet because the Workspace Pods reference it by name
	serviceAccount := generateServiceAccount(workspace, workspaceKind)
	if err := ctrl.SetControllerReference(workspace, serviceAccount, r.Scheme); err != nil {
		log.Error(err, "INTERNAL ERROR: unable to set controller reference on ServiceAccount")
		return ctrl.Result{}, err
	}

	// fetch ServiceAccounts
	// NOTE: we filter by ServiceAccounts that are owned by the Workspace, not by name
	//       this allows us to generate a random name for the ServiceAccount with `metadata.generateName`
	var serviceAccountName string
	ownedServiceAccounts := &corev1.ServiceAccountList{}
	listOpts := &client.ListOptions{
		FieldSelector: fields.OneTermEqualSelector(helper.IndexWorkspaceOwnerField, workspace.Name),
		Namespace:     req.Namespace,
	}
	if err := r.List(ctx, ownedServiceAccounts, listOpts); err != nil {
		log.Error(err, "unable to list ServiceAccounts")
		return ctrl.Result{}, err
	}

	// reconcile ServiceAccount
	switch numServiceAccounts := len(ownedServiceAccounts.Items); {
	case numServiceAccounts > 1:
		serviceAccountList := make([]string, len(ownedServiceAccounts.Items))
		for i, sa := range ownedServiceAccounts.Items {
			serviceAccountList[i] = sa.Name
		}
		serviceAccountListString := strings.Join(serviceAccountList, ", ")
		log.Error(nil, "Workspace owns multiple ServiceAccounts", "serviceAccounts", serviceAccountListString)
		return r.updateWorkspaceState(ctx, log, workspace,
			kubefloworgv1beta1.WorkspaceStateError,
			fmt.Sprintf(stateMsgErrorMultipleServiceAccounts, serviceAccountListString),
		)
	case numServiceAccounts == 0:
		if err := r.Create(ctx, serviceAccount); err != nil {
			log.Error(err, "unable to create ServiceAccount")
			return r.updateWorkspaceStateThenError(ctx, log, workspace,
				kubefloworgv1beta1.WorkspaceStateError,
				fmt.Sprintf(stateMsgErrorCreateServiceAccount, err.Error()),
				err,
			)
		}
		serviceAccountName = serviceAccount.Name
		log.V(2).Info("ServiceAccount created", "serviceAccount", serviceAccountName)
	default:
		foundServiceAccount := &ownedServiceAccounts.Items[0]
		serviceAccountName = foundServiceAccount.Name
		// NOTE: the owner index matches by Workspace name, the found ServiceAccount may
		//       retain the controller reference of a previously deleted Workspace instance with the same
		//       name (different UID), or reference an older APIVersion across CRD promotions.
		//       ReplaceWorkspaceAsController ensures the current Workspace adopts the resource.
		controllerRefUpdated, err := helper.ReplaceWorkspaceAsController(foundServiceAccount, workspace, r.Scheme)
		if err != nil {
			// should never happen, we only list ServiceAccounts that are owned by a Workspace
			// and ReplaceWorkspaceAsController only fails if the current controller is not a Workspace.
			log.Error(err, "INTERNAL ERROR: unable to replace controller reference on ServiceAccount")
			return ctrl.Result{}, err
		}
		serviceAccountFieldsUpdated, err := helper.CopyServiceAccountFields(serviceAccount, foundServiceAccount)
		if err != nil {
			return r.updateWorkspaceStateThenError(ctx, log, workspace,
				kubefloworgv1beta1.WorkspaceStateError,
				fmt.Sprintf(stateMsgErrorUpdateServiceAccount, serviceAccountName, err.Error()),
				err,
			)
		}
		if serviceAccountFieldsUpdated || controllerRefUpdated {
			if err := r.Update(ctx, foundServiceAccount); err != nil {
				if apierrors.IsConflict(err) {
					log.V(2).Info("update conflict while updating ServiceAccount, will requeue", "serviceAccount", serviceAccountName, "error", err.Error())
					return ctrl.Result{RequeueAfter: 1}, nil
				}
				log.Error(err, "unable to update ServiceAccount", "serviceAccount", serviceAccountName)
				return r.updateWorkspaceStateThenError(ctx, log, workspace,
					kubefloworgv1beta1.WorkspaceStateError,
					fmt.Sprintf(stateMsgErrorUpdateServiceAccount, serviceAccountName, err.Error()),
					err,
				)
			}
			log.V(2).Info("ServiceAccount updated", "serviceAccount", serviceAccountName)
		}
		serviceAccount = foundServiceAccount
	}

	// generate StatefulSet
	statefulSet, err := generateStatefulSet(workspace, workspaceKind, &currentImageConfig.Spec, &currentPodConfig.Spec, serviceAccount)
	if err != nil {
		log.V(0).Info("failed to generate StatefulSet for Workspace", "error", err.Error())
		return r.updateWorkspaceState(ctx, log, workspace,
			kubefloworgv1beta1.WorkspaceStateError,
			fmt.Sprintf(stateMsgErrorGenFailureStatefulSet, err.Error()),
		)
	}
	if err := ctrl.SetControllerReference(workspace, statefulSet, r.Scheme); err != nil {
		log.Error(err, "INTERNAL ERROR: unable to set controller reference on StatefulSet")
		return ctrl.Result{}, err
	}

	// fetch StatefulSets
	// NOTE: we filter by StatefulSets that are owned by the Workspace, not by name
	//	     this allows us to generate a random name for the StatefulSet with `metadata.generateName`
	var statefulSetName string
	ownedStatefulSets := &appsv1.StatefulSetList{}
	listOpts = &client.ListOptions{
		FieldSelector: fields.OneTermEqualSelector(helper.IndexWorkspaceOwnerField, workspace.Name),
		Namespace:     req.Namespace,
	}
	if err := r.List(ctx, ownedStatefulSets, listOpts); err != nil {
		log.Error(err, "unable to list StatefulSets")
		return ctrl.Result{}, err
	}

	// reconcile StatefulSet
	switch numSts := len(ownedStatefulSets.Items); {
	case numSts > 1:
		statefulSetList := make([]string, len(ownedStatefulSets.Items))
		for i, sts := range ownedStatefulSets.Items {
			statefulSetList[i] = sts.Name
		}
		statefulSetListString := strings.Join(statefulSetList, ", ")
		log.Error(nil, "Workspace owns multiple StatefulSets", "statefulSets", statefulSetListString)
		return r.updateWorkspaceState(ctx, log, workspace,
			kubefloworgv1beta1.WorkspaceStateError,
			fmt.Sprintf(stateMsgErrorMultipleStatefulSets, statefulSetListString),
		)
	case numSts == 0:
		// Generate a random 5-character suffix (matching Kubernetes SimpleNameGenerator) and create
		// the StatefulSet directly via Server-Side Apply so that controller-managed fields are owned
		// exclusively by our Apply field manager from creation (avoiding shared Update+Apply ownership
		// that would prevent SSA from pruning removed fields).
		statefulSetName = fmt.Sprintf("%s%s", statefulSet.GenerateName, utilrand.String(5))
		stsApplyConfig, err := helper.BuildStatefulSetApplyConfiguration(statefulSet, statefulSetName)
		if err != nil {
			log.Error(err, "INTERNAL ERROR: unable to build StatefulSet apply configuration", "statefulSet", statefulSetName)
			return ctrl.Result{}, err
		}
		if err := r.Apply(ctx, stsApplyConfig, client.FieldOwner(helper.ControllerFieldOwner), client.ForceOwnership); err != nil {
			log.Error(err, "unable to create StatefulSet", "statefulSet", statefulSetName)
			return r.updateWorkspaceStateThenError(ctx, log, workspace,
				kubefloworgv1beta1.WorkspaceStateError,
				fmt.Sprintf(stateMsgErrorCreateStatefulSet, err.Error()),
				err,
			)
		}
		statefulSet.Name = statefulSetName
		if stsApplyConfig.UID != nil {
			statefulSet.UID = *stsApplyConfig.UID
		}
		if stsApplyConfig.Generation != nil {
			statefulSet.Generation = *stsApplyConfig.Generation
		}
		if stsApplyConfig.ResourceVersion != nil {
			statefulSet.ResourceVersion = *stsApplyConfig.ResourceVersion
		}
		log.V(2).Info("StatefulSet created", "statefulSet", statefulSetName)
	default:
		foundStatefulSet := &ownedStatefulSets.Items[0]
		statefulSetName = foundStatefulSet.Name
		// NOTE: the owner index matches by Workspace name, the found StatefulSet may
		//       retain the controller reference of a previously deleted Workspace instance with the same
		//       name (different UID), or reference an older APIVersion across CRD promotions.
		//       ReplaceWorkspaceAsController ensures the current Workspace adopts the resource.
		//       Because metadata.ownerReferences is a list-map keyed by UID, Server-Side Apply
		//       cannot remove an old ownerReference with a different UID owned by another manager,
		//       so we patch ownerReferences first when re-adoption is needed.
		origStatefulSet := foundStatefulSet.DeepCopy()
		controllerRefUpdated, err := helper.ReplaceWorkspaceAsController(foundStatefulSet, workspace, r.Scheme)
		if err != nil {
			// should never happen, we only list StatefulSets that are owned by a Workspace
			// and ReplaceWorkspaceAsController only fails if the current controller is not a Workspace.
			log.Error(err, "INTERNAL ERROR: unable to replace controller reference on StatefulSet")
			return ctrl.Result{}, err
		}
		if controllerRefUpdated {
			if err := r.Patch(ctx, foundStatefulSet, client.MergeFrom(origStatefulSet)); err != nil {
				if apierrors.IsConflict(err) {
					log.V(2).Info("update conflict while updating StatefulSet controller reference, will requeue", "statefulSet", statefulSetName, "error", err.Error())
					return ctrl.Result{RequeueAfter: 1}, nil
				}
				log.Error(err, "unable to update StatefulSet controller reference", "statefulSet", statefulSetName)
				return r.updateWorkspaceStateThenError(ctx, log, workspace,
					kubefloworgv1beta1.WorkspaceStateError,
					fmt.Sprintf(stateMsgErrorUpdateStatefulSet, statefulSetName, err.Error()),
					err,
				)
			}
			log.V(2).Info("StatefulSet controller reference updated", "statefulSet", statefulSetName)
		}

		// Reconcile the StatefulSet using Server-Side Apply so that Kubernetes field management
		// tracks only controller-owned fields without conflicting with API server defaults or
		// mutating admission webhooks / service meshes.
		stsApplyConfig, err := helper.BuildStatefulSetApplyConfiguration(statefulSet, statefulSetName)
		if err != nil {
			log.Error(err, "INTERNAL ERROR: unable to build StatefulSet apply configuration", "statefulSet", statefulSetName)
			return ctrl.Result{}, err
		}
		prevResourceVersion := foundStatefulSet.ResourceVersion
		if err := r.Apply(ctx, stsApplyConfig, client.FieldOwner(helper.ControllerFieldOwner), client.ForceOwnership); err != nil {
			if apierrors.IsConflict(err) {
				log.V(2).Info("apply conflict while updating StatefulSet, will requeue", "statefulSet", statefulSetName, "error", err.Error())
				return ctrl.Result{RequeueAfter: 1}, nil
			}
			log.Error(err, "unable to apply StatefulSet", "statefulSet", statefulSetName)
			return r.updateWorkspaceStateThenError(ctx, log, workspace,
				kubefloworgv1beta1.WorkspaceStateError,
				fmt.Sprintf(stateMsgErrorUpdateStatefulSet, statefulSetName, err.Error()),
				err,
			)
		}
		if stsApplyConfig.UID != nil {
			foundStatefulSet.UID = *stsApplyConfig.UID
		}
		if stsApplyConfig.Generation != nil {
			foundStatefulSet.Generation = *stsApplyConfig.Generation
		}
		if stsApplyConfig.ResourceVersion != nil {
			foundStatefulSet.ResourceVersion = *stsApplyConfig.ResourceVersion
		}
		if stsApplyConfig.Status != nil {
			if stsApplyConfig.Status.ObservedGeneration != nil {
				foundStatefulSet.Status.ObservedGeneration = *stsApplyConfig.Status.ObservedGeneration
			}
			if stsApplyConfig.Status.UpdateRevision != nil {
				foundStatefulSet.Status.UpdateRevision = *stsApplyConfig.Status.UpdateRevision
			}
		}
		if foundStatefulSet.ResourceVersion != prevResourceVersion {
			log.V(2).Info("StatefulSet updated", "statefulSet", statefulSetName)
		}
		statefulSet = foundStatefulSet
	}

	// generate Service
	service, err := generateService(workspace, workspaceKind, currentImageConfig.Spec)
	if err != nil {
		log.V(0).Info("failed to generate Service for Workspace", "error", err.Error())
		return r.updateWorkspaceState(ctx, log, workspace,
			kubefloworgv1beta1.WorkspaceStateError,
			fmt.Sprintf(stateMsgErrorGenFailureService, err.Error()),
		)
	}
	if err := ctrl.SetControllerReference(workspace, service, r.Scheme); err != nil {
		log.Error(err, "INTERNAL ERROR: unable to set controller reference on Service")
		return ctrl.Result{}, err
	}

	// fetch Services
	// NOTE: we filter by Services that are owned by the Workspace, not by name
	//	     this allows us to generate a random name for the Service with `metadata.generateName`
	var serviceName string
	ownedServices := &corev1.ServiceList{}
	listOpts = &client.ListOptions{
		FieldSelector: fields.OneTermEqualSelector(helper.IndexWorkspaceOwnerField, workspace.Name),
		Namespace:     req.Namespace,
	}
	if err := r.List(ctx, ownedServices, listOpts); err != nil {
		log.Error(err, "unable to list Services")
		return ctrl.Result{}, err
	}

	// reconcile Service
	switch numServices := len(ownedServices.Items); {
	case numServices > 1:
		serviceList := make([]string, len(ownedServices.Items))
		for i, svc := range ownedServices.Items {
			serviceList[i] = svc.Name
		}
		serviceListString := strings.Join(serviceList, ", ")
		log.Error(nil, "Workspace owns multiple Services", "services", serviceListString)
		return r.updateWorkspaceState(ctx, log, workspace,
			kubefloworgv1beta1.WorkspaceStateError,
			fmt.Sprintf(stateMsgErrorMultipleServices, serviceListString),
		)
	case numServices == 0:
		if err := r.Create(ctx, service); err != nil {
			log.Error(err, "unable to create Service")
			return r.updateWorkspaceStateThenError(ctx, log, workspace,
				kubefloworgv1beta1.WorkspaceStateError,
				fmt.Sprintf(stateMsgErrorCreateService, err.Error()),
				err,
			)
		}
		serviceName = service.Name
		log.V(2).Info("Service created", "service", serviceName)
	default:
		foundService := &ownedServices.Items[0]
		serviceName = foundService.Name
		// NOTE: the owner index matches by Workspace name, the found Service may
		//       retain the controller reference of a previously deleted Workspace instance with the same
		//       name (different UID), or reference an older APIVersion across CRD promotions.
		//       ReplaceWorkspaceAsController ensures the current Workspace adopts the resource.
		controllerRefUpdated, err := helper.ReplaceWorkspaceAsController(foundService, workspace, r.Scheme)
		if err != nil {
			// should never happen, we only list Services that are owned by a Workspace
			// and ReplaceWorkspaceAsController only fails if the current controller is not a Workspace.
			log.Error(err, "INTERNAL ERROR: unable to replace controller reference on Service")
			return ctrl.Result{}, err
		}
		if helper.CopyServiceFields(service, foundService) || controllerRefUpdated {
			if err := r.Update(ctx, foundService); err != nil {
				if apierrors.IsConflict(err) {
					log.V(2).Info("update conflict while updating Service, will requeue", "service", serviceName, "error", err.Error())
					return ctrl.Result{RequeueAfter: 1}, nil
				}
				log.Error(err, "unable to update Service", "service", serviceName)
				return r.updateWorkspaceStateThenError(ctx, log, workspace,
					kubefloworgv1beta1.WorkspaceStateError,
					fmt.Sprintf(stateMsgErrorUpdateService, serviceName, err.Error()),
					err,
				)
			}
			log.V(2).Info("Service updated", "service", serviceName)
		}
		// Update service var to the found Service, so it can be used to generate the VirtualService
		service = foundService
	}

	if r.Config.UseIstio {
		// generate VirtualService
		virtualsvc, err := r.generateVirtualService(workspace, workspaceKind, service, currentImageConfig.Spec)
		if err != nil {
			return r.updateWorkspaceState(ctx, log, workspace,
				kubefloworgv1beta1.WorkspaceStateError,
				fmt.Sprintf(stateMsgErrorGenFailureVirtualService, err.Error()),
			)
		}
		if err := ctrl.SetControllerReference(workspace, virtualsvc, r.Scheme); err != nil {
			log.Error(err, "INTERNAL ERROR: unable to set controller reference on VirtualService")
			return ctrl.Result{}, err
		}

		// fetch VirtualServices
		// NOTE: we filter by VirtualServices that are owned by the Workspace, not by name
		//	     this allows us to generate a random name for the virtualService with `metadata.generateName`
		var virtualServiceName string
		ownedVirtualServices := &istiov1.VirtualServiceList{}
		listOpts = &client.ListOptions{
			FieldSelector: fields.OneTermEqualSelector(helper.IndexWorkspaceOwnerField, workspace.Name),
			Namespace:     req.Namespace,
		}
		if err := r.List(ctx, ownedVirtualServices, listOpts); err != nil {
			log.Error(err, "unable to list VirtualServices")
			return ctrl.Result{}, err
		}

		switch numVirtualServices := len(ownedVirtualServices.Items); {
		case numVirtualServices > 1:
			virtualServiceList := make([]string, len(ownedVirtualServices.Items))
			for i, vs := range ownedVirtualServices.Items {
				virtualServiceList[i] = vs.Name
			}
			virtualServiceListString := strings.Join(virtualServiceList, ", ")
			log.Error(nil, "Workspace owns multiple VirtualServices", "virtualServices", virtualServiceListString)
			return r.updateWorkspaceState(ctx, log, workspace,
				kubefloworgv1beta1.WorkspaceStateError,
				fmt.Sprintf(stateMsgErrorMultipleVirtualServices, virtualServiceListString),
			)
		case numVirtualServices == 0:
			if err := r.Create(ctx, virtualsvc); err != nil {
				log.Error(err, "unable to create VirtualService")
				return r.updateWorkspaceStateThenError(ctx, log, workspace,
					kubefloworgv1beta1.WorkspaceStateError,
					fmt.Sprintf(stateMsgErrorCreateVirtualService, err.Error()),
					err,
				)
			}
			virtualServiceName = virtualsvc.Name
			log.V(2).Info("VirtualService created", "virtualService", virtualServiceName)
		default:
			foundVirtualService := ownedVirtualServices.Items[0]
			virtualServiceName = foundVirtualService.Name
			// NOTE: the owner index matches by Workspace name, the found VirtualService may
			//       retain the controller reference of a previously deleted Workspace instance with the same
			//       name (different UID), or reference an older APIVersion across CRD promotions.
			//       ReplaceWorkspaceAsController ensures the current Workspace adopts the resource.
			controllerRefUpdated, err := helper.ReplaceWorkspaceAsController(foundVirtualService, workspace, r.Scheme)
			if err != nil {
				// should never happen, we only list VirtualServices that are owned by a Workspace
				// and ReplaceWorkspaceAsController only fails if the current controller is not a Workspace.
				log.Error(err, "INTERNAL ERROR: unable to replace controller reference on VirtualService")
				return ctrl.Result{}, err
			}
			if helper.CopyVirtualServiceFields(virtualsvc, foundVirtualService) || controllerRefUpdated {
				if err := r.Update(ctx, foundVirtualService); err != nil {
					if apierrors.IsConflict(err) {
						log.V(2).Info("update conflict while updating VirtualService, will requeue", "virtualService", virtualServiceName, "error", err.Error())
						return ctrl.Result{RequeueAfter: 1}, nil
					}
					log.Error(err, "unable to update VirtualService", "virtualService", virtualServiceName)
					return r.updateWorkspaceStateThenError(ctx, log, workspace,
						kubefloworgv1beta1.WorkspaceStateError,
						fmt.Sprintf(stateMsgErrorUpdateVirtualService, virtualServiceName, err.Error()),
						err,
					)
				}
				log.V(2).Info("VirtualService updated", "virtualService", virtualServiceName)
			}
		}
	}

	// reconcile RoleBindings
	result, err := r.reconcileRoleBindings(ctx, log, workspace, workspaceKind, serviceAccount)
	if err != nil {
		return ctrl.Result{}, err
	}
	if result.RequeueAfter > 0 {
		// reconcileRoleBindings sometimes needs to requeue immediately with no error (in case of update conflict)
		return result, nil
	}

	// fetch Pod
	// NOTE: the first StatefulSet Pod is always called "{statefulSetName}-0"
	podName := fmt.Sprintf("%s-0", statefulSetName)
	pod := &corev1.Pod{}
	if err := r.Get(ctx, client.ObjectKey{Name: podName, Namespace: req.Namespace}, pod); err != nil {
		if apierrors.IsNotFound(err) {
			pod = nil
		} else {
			log.Error(err, "unable to get Pod", "pod", podName)
			return ctrl.Result{}, err
		}
	}

	if pod != nil {
		// ensure the pod is owned by the StatefulSet,
		// NOTE: this ensures we don't delete a pod that is not managed by the StatefulSet
		podOwner := metav1.GetControllerOf(pod)
		if podOwner == nil || podOwner.UID != statefulSet.UID {
			return r.updateWorkspaceState(ctx, log, workspace,
				kubefloworgv1beta1.WorkspaceStateError,
				fmt.Sprintf(stateMsgErrorPodNotOwnedByStatefulSet, pod.Name, statefulSet.Name),
			)
		}

		// check if the StatefulSet has a pending revision for the Pod
		if statefulSet.Generation == statefulSet.Status.ObservedGeneration &&
			statefulSet.Status.UpdateRevision != "" &&
			pod.Labels[appsv1.StatefulSetRevisionLabel] != statefulSet.Status.UpdateRevision {

			// if the pod is already being deleted, we don't need to delete it again
			if pod.GetDeletionTimestamp() != nil {
				return r.updateWorkspaceStateThenResult(ctx, log, workspace,
					kubefloworgv1beta1.WorkspaceStateTerminating,
					stateMsgTerminating,
					ctrl.Result{RequeueAfter: 5 * time.Second},
				)
			}

			// delete the pod to trigger a new rollout
			// NOTE: we use the "OnDelete" update strategy, so the StatefulSet will never roll out pod
			//       updates automatically, and we must delete the pod to trigger a new rollout
			err := r.Delete(ctx, pod, &client.DeleteOptions{
				Preconditions: &metav1.Preconditions{
					UID:             &pod.UID,
					ResourceVersion: &pod.ResourceVersion,
				},
			})
			if err != nil {
				if apierrors.IsNotFound(err) {
					// pod was already deleted, we need to requeue to check if a new pod is created
					return ctrl.Result{RequeueAfter: 5 * time.Second}, nil
				}
				if apierrors.IsConflict(err) {
					// we tried to delete the pod, but it was not in the same state as our cache,
					// we need to requeue so our cache is updated and we can try again
					log.V(2).Info("conflict while deleting pod, will requeue", "pod", pod.Name, "error", err.Error())
					return ctrl.Result{RequeueAfter: 1}, nil
				}
				log.Error(err, "unable to delete Pod", "pod", pod.Name)
				return r.updateWorkspaceStateThenError(ctx, log, workspace,
					kubefloworgv1beta1.WorkspaceStateError,
					fmt.Sprintf(stateMsgErrorDeletePod, pod.Name, err.Error()),
					err,
				)
			}

			// we deleted the pod, we need to requeue to check if a new pod is created
			return r.updateWorkspaceStateThenResult(ctx, log, workspace,
				kubefloworgv1beta1.WorkspaceStateTerminating,
				stateMsgTerminating,
				ctrl.Result{RequeueAfter: 5 * time.Second},
			)
		}
	}

	// populate the Workspace status
	workspaceStatus, result, err := r.generateWorkspaceStatus(ctx, log, workspace, pod, statefulSet, serviceAccount)
	if err != nil {
		return r.updateWorkspaceStateThenError(ctx, log, workspace,
			kubefloworgv1beta1.WorkspaceStateError,
			fmt.Sprintf(stateMsgErrorGenFailureWorkspaceStatus, err.Error()),
			err,
		)
	}
	workspace.Status = workspaceStatus

	// reconcile the activity probe and activity rules
	//  - this may run an activity probe, update `status.activity`, and pause the Workspace
	//  - it returns a requeue result used to schedule the next probe (unless a more urgent
	//    requeue was already requested by the status generation above)
	activityResult, paused, err := r.reconcileActivity(ctx, log, workspace, workspaceKind, currentPodConfig, pod)
	if err != nil {
		return ctrl.Result{}, err
	}
	result = mergeReconcileResult(result, activityResult)

	// update the Workspace status, if it has changed
	if !equality.Semantic.DeepEqual(currentStatus, workspace.Status) {
		if err := r.Status().Update(ctx, workspace); err != nil {
			if apierrors.IsConflict(err) {
				log.V(2).Info("update conflict while updating Workspace status, will requeue", "workspace", workspace.Name, "error", err.Error())
				return ctrl.Result{RequeueAfter: 1}, nil
			}
			log.Error(err, "unable to update Workspace status")
			return ctrl.Result{}, err
		}
	}

	// if the Workspace was paused by the activity rules, patch `spec.paused`
	//  - this is done after the status update so the activity status reflecting the
	//    pause decision is persisted regardless of the outcome of this patch
	//  - a MergeFrom patch (rather than a full Update) is used so we only send the
	//    `spec.paused` change and avoid clobbering any concurrent spec modifications
	//  - `Status().Update` above overwrites `workspace` with the API server response (where
	//    `spec.paused` was still false/unmodified), so we re-apply `spec.paused = true` here
	if paused {
		workspace.Spec.Paused = true
		if err := r.Patch(ctx, workspace, client.MergeFrom(originalWorkspace)); err != nil {
			if apierrors.IsConflict(err) {
				log.V(2).Info("update conflict while pausing Workspace, will requeue", "workspace", workspace.Name, "error", err.Error())
				return ctrl.Result{RequeueAfter: 1}, nil
			}
			log.Error(err, "unable to pause Workspace")
			return ctrl.Result{}, err
		}
		log.V(1).Info("Workspace paused due to inactivity")
		// no need to requeue for probing once paused
		return ctrl.Result{}, nil
	}

	return result, nil
}

// mergeReconcileResult combines two reconcile results, preferring the sooner requeue.
func mergeReconcileResult(a, b ctrl.Result) ctrl.Result {
	switch {
	case a.RequeueAfter <= 0:
		return b
	case b.RequeueAfter <= 0:
		return a
	case a.RequeueAfter <= b.RequeueAfter:
		return a
	default:
		return b
	}
}

// SetupWithManager sets up the controller with the Manager.
func (r *WorkspaceReconciler) SetupWithManager(mgr ctrl.Manager, opts *controller.Options) error {

	// NOTE: the SetupManagerFieldIndexers() helper in `helper/index.go` should have already been
	//       called on `mgr` by the time this function is called, so the indexes are already set up

	// function to convert pod events to reconcile requests for workspaces
	mapPodToRequest := func(ctx context.Context, object client.Object) []reconcile.Request {
		return []reconcile.Request{
			{
				NamespacedName: types.NamespacedName{
					Name:      object.GetLabels()[workspaceNameLabel],
					Namespace: object.GetNamespace(),
				},
			},
		}
	}

	// predicate function to filter pods that are labeled with the "workspace-name" label key
	predPodHasWSLabel := predicate.NewPredicateFuncs(func(object client.Object) bool {
		_, labelExists := object.GetLabels()[workspaceNameLabel]
		return labelExists
	})

	// Build the controller with core resources
	controllerBuilder := ctrl.NewControllerManagedBy(mgr).
		WithOptions(*opts).
		For(&kubefloworgv1beta1.Workspace{}).
		Owns(&appsv1.StatefulSet{}).
		Owns(&corev1.Service{}).
		Owns(&corev1.ServiceAccount{}).
		Owns(&rbacv1.RoleBinding{})

	if r.Config != nil && r.Config.UseIstio {
		controllerBuilder = controllerBuilder.Owns(&istiov1.VirtualService{})
	}

	controllerBuilder = controllerBuilder.
		Watches(
			&kubefloworgv1beta1.WorkspaceKind{},
			handler.EnqueueRequestsFromMapFunc(r.mapWorkspaceKindToRequest),
			builder.WithPredicates(predicate.GenerationChangedPredicate{}),
		).
		Watches(
			&corev1.Pod{},
			handler.EnqueueRequestsFromMapFunc(mapPodToRequest),
			builder.WithPredicates(predicate.ResourceVersionChangedPredicate{}, predPodHasWSLabel),
		)

	// Watch Warning Events for owned Pods and StatefulSets, so that a Workspace is reconciled as
	// soon as one is posted (rather than waiting for a Pod update or a requeue).
	//
	// NOTE: registering this watch creates a cluster-wide Event informer, whose size is bounded only
	//       by the API server's `--event-ttl`, so `--watch-warning-events` exists as a kill switch
	//       for clusters where an event storm would OOM the controller. Disabling it only removes
	//       the event-driven TRIGGER: `generateWorkspaceState()` still reports Warning Events in
	//       `status.stateMessage`, by reading them directly from the API server.
	if r.Config != nil && r.Config.WatchWarningEvents {
		controllerBuilder = controllerBuilder.Watches(
			&corev1.Event{},
			handler.EnqueueRequestsFromMapFunc(r.mapEventToRequest),
			builder.WithPredicates(predWarningEvent),
		)
	}

	return controllerBuilder.Complete(r)
}

// updateWorkspaceStateThenError attempts to immediately update the Workspace status with the provided state and message, then returns the provided error
func (r *WorkspaceReconciler) updateWorkspaceStateThenError(ctx context.Context, log logr.Logger, workspace *kubefloworgv1beta1.Workspace, state kubefloworgv1beta1.WorkspaceState, message string, thenError error) (ctrl.Result, error) { //nolint:unparam
	result, err := r.updateWorkspaceState(ctx, log, workspace, state, message)
	if err != nil {
		return ctrl.Result{}, err
	}
	if result.RequeueAfter > 0 {
		// updateWorkspaceState sometimes needs to requeue immediately with no error (in case of update conflict)
		return result, nil
	}
	return result, thenError
}

// updateWorkspaceStateThenResult attempts to immediately update the Workspace status with the provided state and message, then returns the provided result
func (r *WorkspaceReconciler) updateWorkspaceStateThenResult(ctx context.Context, log logr.Logger, workspace *kubefloworgv1beta1.Workspace, state kubefloworgv1beta1.WorkspaceState, message string, thenResult ctrl.Result) (ctrl.Result, error) {
	result, err := r.updateWorkspaceState(ctx, log, workspace, state, message)
	if err != nil {
		return ctrl.Result{}, err
	}
	if result.RequeueAfter > 0 {
		// updateWorkspaceState sometimes needs to requeue immediately with no error (in case of update conflict)
		return result, nil
	}
	return thenResult, nil
}

// updateWorkspaceState attempts to immediately update the Workspace status with the provided state and message
func (r *WorkspaceReconciler) updateWorkspaceState(ctx context.Context, log logr.Logger, workspace *kubefloworgv1beta1.Workspace, state kubefloworgv1beta1.WorkspaceState, message string) (ctrl.Result, error) {
	if workspace == nil {
		return ctrl.Result{}, fmt.Errorf("provided Workspace was nil")
	}
	if workspace.Status.State != state || workspace.Status.StateMessage != message {
		workspace.Status.State = state
		workspace.Status.StateMessage = message
		if err := r.Status().Update(ctx, workspace); err != nil {
			if apierrors.IsConflict(err) {
				log.V(2).Info("update conflict while updating Workspace status, will requeue", "workspace", workspace.Name, "error", err.Error())
				return ctrl.Result{RequeueAfter: 1}, nil
			}
			log.Error(err, "unable to update Workspace status")
			return ctrl.Result{}, err
		}
	}
	return ctrl.Result{}, nil
}

// mapWorkspaceKindToRequest converts WorkspaceKind events to reconcile requests for Workspaces
func (r *WorkspaceReconciler) mapWorkspaceKindToRequest(ctx context.Context, workspaceKind client.Object) []reconcile.Request {
	attachedWorkspaces := &kubefloworgv1beta1.WorkspaceList{}
	listOps := &client.ListOptions{
		FieldSelector: fields.OneTermEqualSelector(helper.IndexWorkspaceKindField, workspaceKind.GetName()),
		Namespace:     "", // fetch Workspaces in all namespaces
	}
	err := r.List(ctx, attachedWorkspaces, listOps)
	if err != nil {
		return []reconcile.Request{}
	}

	requests := make([]reconcile.Request, len(attachedWorkspaces.Items))
	for i, item := range attachedWorkspaces.Items {
		requests[i] = reconcile.Request{
			NamespacedName: types.NamespacedName{
				Name:      item.GetName(),
				Namespace: item.GetNamespace(),
			},
		}
	}
	return requests
}

// isWarningEvent checks if the object is a Warning-type Event for a Pod or StatefulSet.
// While the cache streams only Warning events from the API server, filtering for Pod and
// StatefulSet kinds specifically is done here because Kubernetes field selectors do not
// support OR / set-based filtering across kinds.
func isWarningEvent(ev *corev1.Event) bool {
	if ev.Type != corev1.EventTypeWarning {
		return false
	}
	return ev.InvolvedObject.Kind == kindPod || ev.InvolvedObject.Kind == kindStatefulSet
}

// predWarningEvent filters for Warning-type events on owned Pods and StatefulSets on creation only
var predWarningEvent = predicate.Funcs{
	CreateFunc: func(e event.CreateEvent) bool {
		ev, ok := e.Object.(*corev1.Event)
		if !ok {
			return false
		}
		return isWarningEvent(ev)
	},
	UpdateFunc: func(e event.UpdateEvent) bool {
		// we need to reconcile on updates because when there are multiple warning events causing the workspace
		// to be in an error state, and one is resolved, we need to update the workspace state to reflect the
		// warning event that is still firing.
		//
		// TODO: the need for this can probably be avoided if we always requeue workspaces which have
		//       a state derived from warning events (e.g. every 1-5 minutes).
		//
		newEv, ok := e.ObjectNew.(*corev1.Event)
		if !ok {
			return false
		}
		return isWarningEvent(newEv)
	},
	DeleteFunc: func(e event.DeleteEvent) bool {
		return false // Deleting an event should not trigger parent reconciliation
	},
	GenericFunc: func(e event.GenericEvent) bool {
		return false
	},
}

// mapEventToRequest converts Warning Event objects on owned resources to reconcile requests for Workspaces
func (r *WorkspaceReconciler) mapEventToRequest(ctx context.Context, obj client.Object) []reconcile.Request {
	ev, ok := obj.(*corev1.Event)
	if !ok || ev.InvolvedObject.UID == "" {
		return nil
	}
	if ev.InvolvedObject.Kind != kindPod && ev.InvolvedObject.Kind != kindStatefulSet {
		return nil
	}

	workspaces := &kubefloworgv1beta1.WorkspaceList{}
	listOpts := &client.ListOptions{
		FieldSelector: fields.OneTermEqualSelector(
			helper.IndexWorkspaceOwnedResourceUIDField,
			string(ev.InvolvedObject.UID),
		),
		Namespace: ev.InvolvedObject.Namespace,
	}
	if err := r.List(ctx, workspaces, listOpts); err != nil {
		return nil
	}

	requests := make([]reconcile.Request, 0, len(workspaces.Items))
	for _, ws := range workspaces.Items {
		requests = append(requests, reconcile.Request{
			NamespacedName: client.ObjectKeyFromObject(&ws),
		})
	}
	return requests
}

// getImageConfig returns the current and desired (after redirects) ImageConfigValues for the Workspace
func getImageConfig(workspace *kubefloworgv1beta1.Workspace, workspaceKind *kubefloworgv1beta1.WorkspaceKind) (*kubefloworgv1beta1.ImageConfigValue, *kubefloworgv1beta1.ImageConfigValue, []kubefloworgv1beta1.WorkspacePodOptionRedirectStep, error) {
	imageConfigIdMap := make(map[string]kubefloworgv1beta1.ImageConfigValue)
	for _, imageConfig := range workspaceKind.Spec.PodTemplate.Options.ImageConfig.Values {
		imageConfigIdMap[imageConfig.Id] = imageConfig
	}

	// get currently selected imageConfig (ignoring any redirects)
	currentImageConfigKey := workspace.Spec.PodTemplate.Options.ImageConfig
	currentImageConfig, ok := imageConfigIdMap[currentImageConfigKey]
	if !ok {
		return nil, nil, nil, fmt.Errorf("imageConfig with id %q not found", currentImageConfigKey)
	}

	// follow any redirects to get the desired imageConfig
	desiredImageConfig := currentImageConfig
	var redirectChain []kubefloworgv1beta1.WorkspacePodOptionRedirectStep
	visitedNodes := map[string]bool{currentImageConfig.Id: true}
	for desiredImageConfig.Redirect != nil {
		if visitedNodes[desiredImageConfig.Redirect.To] {
			return nil, nil, nil, fmt.Errorf("imageConfig with id %q has a circular redirect", desiredImageConfig.Id)
		}
		nextNode, ok := imageConfigIdMap[desiredImageConfig.Redirect.To]
		if !ok {
			return nil, nil, nil, fmt.Errorf("imageConfig with id %q not found, was redirected from %q", desiredImageConfig.Redirect.To, desiredImageConfig.Id)
		}
		redirectChain = append(redirectChain, kubefloworgv1beta1.WorkspacePodOptionRedirectStep{
			Source: desiredImageConfig.Id,
			Target: nextNode.Id,
		})
		desiredImageConfig = nextNode
		visitedNodes[desiredImageConfig.Id] = true
	}

	// if the current imageConfig and desired imageConfig are different, return both
	if currentImageConfig.Id != desiredImageConfig.Id {
		return &currentImageConfig, &desiredImageConfig, redirectChain, nil
	} else {
		return &currentImageConfig, nil, nil, nil
	}
}

// getPodConfig returns the current and desired (after redirects) PodConfigValues for the Workspace
func getPodConfig(workspace *kubefloworgv1beta1.Workspace, workspaceKind *kubefloworgv1beta1.WorkspaceKind) (*kubefloworgv1beta1.PodConfigValue, *kubefloworgv1beta1.PodConfigValue, []kubefloworgv1beta1.WorkspacePodOptionRedirectStep, error) {
	podConfigIdMap := make(map[string]kubefloworgv1beta1.PodConfigValue)
	for _, podConfig := range workspaceKind.Spec.PodTemplate.Options.PodConfig.Values {
		podConfigIdMap[podConfig.Id] = podConfig
	}

	// get currently selected podConfig (ignoring any redirects)
	currentPodConfigKey := workspace.Spec.PodTemplate.Options.PodConfig
	currentPodConfig, ok := podConfigIdMap[currentPodConfigKey]
	if !ok {
		return nil, nil, nil, fmt.Errorf("podConfig with id %q not found", currentPodConfigKey)
	}

	// follow any redirects to get the desired podConfig
	desiredPodConfig := currentPodConfig
	var redirectChain []kubefloworgv1beta1.WorkspacePodOptionRedirectStep
	visitedNodes := map[string]bool{currentPodConfig.Id: true}
	for desiredPodConfig.Redirect != nil {
		if visitedNodes[desiredPodConfig.Redirect.To] {
			return nil, nil, nil, fmt.Errorf("podConfig with id %q has a circular redirect", desiredPodConfig.Id)
		}
		nextNode, ok := podConfigIdMap[desiredPodConfig.Redirect.To]
		if !ok {
			return nil, nil, nil, fmt.Errorf("podConfig with id %q not found, was redirected from %q", desiredPodConfig.Redirect.To, desiredPodConfig.Id)
		}
		redirectChain = append(redirectChain, kubefloworgv1beta1.WorkspacePodOptionRedirectStep{
			Source: desiredPodConfig.Id,
			Target: nextNode.Id,
		})
		desiredPodConfig = nextNode
		visitedNodes[desiredPodConfig.Id] = true
	}

	// if the current podConfig and desired podConfig are different, return both
	if currentPodConfig.Id != desiredPodConfig.Id {
		return &currentPodConfig, &desiredPodConfig, redirectChain, nil
	} else {
		return &currentPodConfig, nil, nil, nil
	}
}

// getWorkspaceConnectPath generates the HTTP path for connecting to a workspace port
func getWorkspaceConnectPath(namespace, workspaceName string, portId kubefloworgv1beta1.PortId) string {
	return fmt.Sprintf(workspaceConnectPathTemplate, namespace, workspaceName, portId)
}

// generateNamePrefix generates a name prefix for a Workspace
// the format is "ws-{WORKSPACE_NAME}-" the workspace name is truncated to fit within the max length
func generateNamePrefix(workspaceName string, maxLength int) string {
	namePrefix := fmt.Sprintf("ws-%s", workspaceName)
	maxLength = maxLength - generateNameSuffixLength // subtract 6 for the `metadata.generateName` suffix
	maxLength = maxLength - 1                        // subtract 1 for the trailing "-"
	if len(namePrefix) > maxLength {
		namePrefix = namePrefix[:min(len(namePrefix), maxLength)]
	}
	if namePrefix[len(namePrefix)-1] != '-' {
		namePrefix = namePrefix + "-"
	}
	return namePrefix
}

// generateServiceAccount generates a ServiceAccount for a Workspace
func generateServiceAccount(workspace *kubefloworgv1beta1.Workspace, workspaceKind *kubefloworgv1beta1.WorkspaceKind) *corev1.ServiceAccount {
	// generate name prefix
	namePrefix := generateNamePrefix(workspace.Name, maxServiceAccountNameLength)

	// generate serviceaccount metadata
	// NOTE: serviceaccount metadata is only configurable at the WorkspaceKind level
	saAnnotations := make(map[string]string)
	saLabels := make(map[string]string)
	if serviceAccountConfig := workspaceKind.Spec.PodTemplate.ServiceAccount; serviceAccountConfig != nil && serviceAccountConfig.Metadata != nil {
		maps.Copy(saAnnotations, serviceAccountConfig.Metadata.Annotations)
		maps.Copy(saLabels, serviceAccountConfig.Metadata.Labels)
	}

	//
	// NOTE: if you add new fields, ensure they are reflected in `helper.CopyServiceAccountFields()`
	//
	return &corev1.ServiceAccount{
		ObjectMeta: metav1.ObjectMeta{
			GenerateName: namePrefix,
			Namespace:    workspace.Namespace,
			Annotations:  saAnnotations,
			// NOTE: the controller-managed labels take precedence over the admin-provided ones
			Labels: labels.Merge(
				saLabels,
				map[string]string{
					workspaceNameLabel: workspace.Name,
				},
			),
		},
	}
}

// generateRoleBinding generates a RoleBinding which grants a ClusterRole to the ServiceAccount of a Workspace,
// this is a namespaced RoleBinding, NOT a ClusterRoleBinding, so the ClusterRole is only granted
// within the Namespace of the Workspace
func generateRoleBinding(workspace *kubefloworgv1beta1.Workspace, serviceAccount *corev1.ServiceAccount, clusterRoleName string) *rbacv1.RoleBinding {
	// generate name prefix
	namePrefix := generateNamePrefix(workspace.Name, maxRoleBindingNameLength)

	//
	// NOTE: if you add new fields, ensure they are reflected in `helper.CopyRoleBindingFields()`
	//
	return &rbacv1.RoleBinding{
		ObjectMeta: metav1.ObjectMeta{
			GenerateName: namePrefix,
			Namespace:    workspace.Namespace,
			Labels: map[string]string{
				workspaceNameLabel: workspace.Name,
			},
		},
		RoleRef: rbacv1.RoleRef{
			APIGroup: rbacv1.GroupName,
			Kind:     "ClusterRole",
			Name:     clusterRoleName,
		},
		Subjects: []rbacv1.Subject{
			{
				Kind:      rbacv1.ServiceAccountKind,
				Name:      serviceAccount.Name,
				Namespace: workspace.Namespace,
			},
		},
	}
}

// reconcileRoleBindings ensures the Workspace owns exactly one RoleBinding for each ClusterRole in the
// WorkspaceKind `spec.podTemplate.serviceAccount.clusterRoles`, and no others
func (r *WorkspaceReconciler) reconcileRoleBindings(ctx context.Context, log logr.Logger, workspace *kubefloworgv1beta1.Workspace, workspaceKind *kubefloworgv1beta1.WorkspaceKind, serviceAccount *corev1.ServiceAccount) (ctrl.Result, error) {

	// build a map of the desired RoleBindings, keyed by the RoleRef (which is immutable)
	desiredRoleBindings := make(map[rbacv1.RoleRef]*rbacv1.RoleBinding)

	// generate the desired RoleBindings for each ClusterRole defined in the WorkspaceKind
	if workspaceKind.Spec.PodTemplate.ServiceAccount != nil {
		for _, clusterRole := range workspaceKind.Spec.PodTemplate.ServiceAccount.ClusterRoles {
			roleBinding := generateRoleBinding(workspace, serviceAccount, clusterRole.Name)
			if err := ctrl.SetControllerReference(workspace, roleBinding, r.Scheme); err != nil {
				log.Error(err, "INTERNAL ERROR: unable to set controller reference on RoleBinding")
				return ctrl.Result{}, err
			}
			desiredRoleBindings[roleBinding.RoleRef] = roleBinding
		}
	}

	// fetch the RoleBindings
	// NOTE: we filter by RoleBindings that are owned by the Workspace, not by name
	//       this allows us to generate a random name for the RoleBindings with `metadata.generateName`
	ownedRoleBindings := &rbacv1.RoleBindingList{}
	listOpts := &client.ListOptions{
		FieldSelector: fields.OneTermEqualSelector(helper.IndexWorkspaceOwnerField, workspace.Name),
		Namespace:     workspace.Namespace,
	}
	if err := r.List(ctx, ownedRoleBindings, listOpts); err != nil {
		log.Error(err, "unable to list RoleBindings")
		return ctrl.Result{}, err
	}

	// process each owned RoleBinding
	for i := range ownedRoleBindings.Items {
		foundRoleBinding := &ownedRoleBindings.Items[i]

		// check if the found RoleBinding is in the desired list
		// NOTE: the `roleRef` is immutable, and is also how we identify the desired RoleBindings,
		//       so if we find one that does not match our desired list, it must be extraneous.
		desiredRoleBinding, isDesired := desiredRoleBindings[foundRoleBinding.RoleRef]

		// if the RoleBinding is desired, update it if needed
		if isDesired {
			// NOTE: the owner index matches by Workspace name, the found RoleBinding may
			//       retain the controller reference of a previously deleted Workspace instance with the same
			//       name (different UID), or reference an older APIVersion across CRD promotions.
			//       ReplaceWorkspaceAsController ensures the current Workspace adopts the resource.
			controllerRefUpdated, err := helper.ReplaceWorkspaceAsController(foundRoleBinding, workspace, r.Scheme)
			if err != nil {
				// should never happen, we only list RoleBindings that are owned by a Workspace
				// and ReplaceWorkspaceAsController only fails if the current controller is not a Workspace.
				log.Error(err, "INTERNAL ERROR: unable to replace controller reference on RoleBinding")
				return ctrl.Result{}, err
			}
			if helper.CopyRoleBindingFields(desiredRoleBinding, foundRoleBinding) || controllerRefUpdated {
				if err = r.Update(ctx, foundRoleBinding); err != nil {
					if apierrors.IsConflict(err) {
						log.V(2).Info("update conflict while updating RoleBinding, will requeue", "roleBinding", foundRoleBinding.Name, "error", err.Error())
						return ctrl.Result{RequeueAfter: 1}, nil
					}
					log.Error(err, "unable to update RoleBinding", "roleBinding", foundRoleBinding.Name)
					return r.updateWorkspaceStateThenError(ctx, log, workspace,
						kubefloworgv1beta1.WorkspaceStateError,
						fmt.Sprintf(stateMsgErrorUpdateRoleBinding, foundRoleBinding.Name, err.Error()),
						err,
					)
				}
				log.V(2).Info("RoleBinding updated", "roleBinding", foundRoleBinding.Name)
			}

			// remove the RoleBinding from the desired map, as we have now "reconciled" this desired RoleBinding.
			// removing it from the map means it will no longer be "desired" for future iterations of this loop,
			// and so any further extraneous RoleBindings for this role will be deleted.
			delete(desiredRoleBindings, foundRoleBinding.RoleRef)
			continue
		}

		// if we reach here, the found RoleBinding is not desired, so we delete it
		err := r.Delete(ctx, foundRoleBinding, &client.DeleteOptions{
			Preconditions: &metav1.Preconditions{
				UID:             &foundRoleBinding.UID,
				ResourceVersion: &foundRoleBinding.ResourceVersion,
			},
		})
		if err != nil {
			if apierrors.IsNotFound(err) {
				// no action is needed
				continue
			}
			if apierrors.IsConflict(err) {
				log.V(2).Info("conflict while deleting RoleBinding, will requeue", "roleBinding", foundRoleBinding.Name, "error", err.Error())
				return ctrl.Result{RequeueAfter: 1}, nil
			}
			log.Error(err, "unable to delete RoleBinding", "roleBinding", foundRoleBinding.Name)
			return r.updateWorkspaceStateThenError(ctx, log, workspace,
				kubefloworgv1beta1.WorkspaceStateError,
				fmt.Sprintf(stateMsgErrorDeleteRoleBinding, foundRoleBinding.Name, err.Error()),
				err,
			)
		}
		log.V(2).Info("RoleBinding deleted", "roleBinding", foundRoleBinding.Name)
	}

	// create any remaining desired RoleBindings that were not found
	for _, roleBinding := range desiredRoleBindings {
		if err := r.Create(ctx, roleBinding); err != nil {
			log.Error(err, "unable to create RoleBinding")
			return r.updateWorkspaceStateThenError(ctx, log, workspace,
				kubefloworgv1beta1.WorkspaceStateError,
				fmt.Sprintf(stateMsgErrorCreateRoleBinding, err.Error()),
				err,
			)
		}
		log.V(2).Info("RoleBinding created", "roleBinding", roleBinding.Name)
	}

	return ctrl.Result{}, nil
}

// generateStatefulSet generates a StatefulSet for a Workspace
func generateStatefulSet(workspace *kubefloworgv1beta1.Workspace, workspaceKind *kubefloworgv1beta1.WorkspaceKind, imageConfigSpec *kubefloworgv1beta1.ImageConfigSpec, podConfigSpec *kubefloworgv1beta1.PodConfigSpec, serviceAccount *corev1.ServiceAccount) (*appsv1.StatefulSet, error) {
	// generate name prefix
	namePrefix := generateNamePrefix(workspace.Name, maxStatefulSetNameLength)

	// generate replica count
	replicas := int32(1)
	if workspace.Spec.Paused {
		replicas = int32(0)
	}

	// generate pod metadata
	//
	// NOTE: precedence is Workspace > podConfig > WorkspaceKind (later copies win on key conflicts);
	//       controller-owned labels are layered on top via labels.Merge when the Pod template is built
	//
	// NOTE: entries in this field are currently NOT allowed and blocked via a CRD CEL validation rules
	// 		 until the security model for Workspace-level Pod metadata is defined and implemented
	podAnnotations := make(map[string]string)
	podLabels := make(map[string]string)
	if workspaceKind.Spec.PodTemplate.PodMetadata != nil {
		maps.Copy(podAnnotations, workspaceKind.Spec.PodTemplate.PodMetadata.Annotations)
		maps.Copy(podLabels, workspaceKind.Spec.PodTemplate.PodMetadata.Labels)
	}
	if podConfigSpec.PodMetadata != nil {
		maps.Copy(podAnnotations, podConfigSpec.PodMetadata.Annotations)
		maps.Copy(podLabels, podConfigSpec.PodMetadata.Labels)
	}
	if workspace.Spec.PodTemplate.PodMetadata != nil {
		maps.Copy(podAnnotations, workspace.Spec.PodTemplate.PodMetadata.Annotations)
		maps.Copy(podLabels, workspace.Spec.PodTemplate.PodMetadata.Labels)
	}

	// generate statefulset metadata
	// NOTE: precedence is podConfig > WorkspaceKind (podConfig copies win on key conflicts);
	//       statefulset metadata is not configurable at the Workspace level
	stsAnnotations := make(map[string]string)
	stsLabels := make(map[string]string)
	if workspaceKind.Spec.PodTemplate.StatefulSetMetadata != nil {
		maps.Copy(stsAnnotations, workspaceKind.Spec.PodTemplate.StatefulSetMetadata.Annotations)
		maps.Copy(stsLabels, workspaceKind.Spec.PodTemplate.StatefulSetMetadata.Labels)
	}
	if podConfigSpec.StatefulSetMetadata != nil {
		maps.Copy(stsAnnotations, podConfigSpec.StatefulSetMetadata.Annotations)
		maps.Copy(stsLabels, podConfigSpec.StatefulSetMetadata.Labels)
	}

	// generate container imagePullPolicy
	imagePullPolicy := corev1.PullIfNotPresent
	if imageConfigSpec.ImagePullPolicy != nil {
		imagePullPolicy = *imageConfigSpec.ImagePullPolicy
	}

	// define go string template functions
	// NOTE: these are used in places like the `extraEnv` values
	containerPortsIdMap := make(map[kubefloworgv1beta1.PortId]kubefloworgv1beta1.ImagePort)
	httpPathPrefixFunc := func(portId kubefloworgv1beta1.PortId) string {
		port, ok := containerPortsIdMap[portId]
		if ok {
			return getWorkspaceConnectPath(workspace.Namespace, workspace.Name, port.Id)
		} else {
			return ""
		}
	}

	// generate container ports
	containerPorts := make([]corev1.ContainerPort, len(imageConfigSpec.Ports))
	seenPorts := make(map[int32]bool)
	for i, port := range imageConfigSpec.Ports {
		if seenPorts[port.Port] {
			return nil, fmt.Errorf("duplicate port number %d in imageConfig", port.Port)
		}
		containerPorts[i] = corev1.ContainerPort{
			Name:          string(port.Id),
			ContainerPort: port.Port,
			Protocol:      corev1.ProtocolTCP,
		}
		seenPorts[port.Port] = true

		// NOTE: we construct this map for use in the go string templates
		containerPortsIdMap[port.Id] = port
	}

	// generate container env
	containerEnv, err := generateContainerEnv(
		workspaceKind.Spec.PodTemplate.PodSpec.MainContainer.ExtraEnv,
		podConfigSpec.ExtraEnv,
		httpPathPrefixFunc,
	)
	if err != nil {
		return nil, err
	}

	// generate container resources
	containerResources := corev1.ResourceRequirements{}
	if podConfigSpec.Resources != nil {
		containerResources = *podConfigSpec.Resources
	}

	// generate scheduler name
	// NOTE: the schedulerName from the podConfig takes precedence over the WorkspaceKind
	//       an empty value causes the Kubernetes API server to apply its own default
	schedulerName := ptr.Deref(workspaceKind.Spec.PodTemplate.PodSpec.SchedulerName, "")
	if podConfigSpec.SchedulerName != nil {
		schedulerName = *podConfigSpec.SchedulerName
	}

	// generate container probes
	mainContainer := workspaceKind.Spec.PodTemplate.PodSpec.MainContainer
	readinessProbe := mainContainer.ReadinessProbe
	livenessProbe := mainContainer.LivenessProbe
	startupProbe := mainContainer.StartupProbe

	// generate volumes and volumeMounts
	volumes := make([]corev1.Volume, 0)
	volumeMounts := make([]corev1.VolumeMount, 0)
	seenVolumeNames := make(map[string]bool)
	seenVolumeMountPaths := make(map[string]bool)

	// add home volume
	if workspace.Spec.PodTemplate.Volumes.Home != nil {
		homeVolume := corev1.Volume{
			Name: "home-volume",
			VolumeSource: corev1.VolumeSource{
				PersistentVolumeClaim: &corev1.PersistentVolumeClaimVolumeSource{
					ClaimName: *workspace.Spec.PodTemplate.Volumes.Home,
				},
			},
		}
		homeVolumeMount := corev1.VolumeMount{
			Name:      homeVolume.Name,
			MountPath: workspaceKind.Spec.PodTemplate.VolumeMountPaths.Home,
		}
		seenVolumeNames[homeVolume.Name] = true
		seenVolumeMountPaths[homeVolumeMount.MountPath] = true
		volumes = append(volumes, homeVolume)
		volumeMounts = append(volumeMounts, homeVolumeMount)
	}

	// add data volumes
	for i, data := range workspace.Spec.PodTemplate.Volumes.Data {
		dataVolume := corev1.Volume{
			Name: fmt.Sprintf("data-volume-%d", i),
			VolumeSource: corev1.VolumeSource{
				PersistentVolumeClaim: &corev1.PersistentVolumeClaimVolumeSource{
					ClaimName: data.PVCName,
				},
			},
		}
		dataVolumeMount := corev1.VolumeMount{
			Name:      dataVolume.Name,
			MountPath: data.MountPath,
		}
		if *data.ReadOnly {
			dataVolume.PersistentVolumeClaim.ReadOnly = true
			dataVolumeMount.ReadOnly = true
		}
		if seenVolumeNames[dataVolume.Name] {
			// silently skip duplicate volume names
			// NOTE: should not be possible because the home volume uses a different name structure
			continue
		}
		if seenVolumeMountPaths[dataVolumeMount.MountPath] {
			// silently skip duplicate mount paths
			// NOTE: this will only happen if the user tries to mount a data volume at the same path as the home
			continue
		}
		seenVolumeNames[dataVolume.Name] = true
		seenVolumeMountPaths[dataVolumeMount.MountPath] = true
		volumes = append(volumes, dataVolume)
		volumeMounts = append(volumeMounts, dataVolumeMount)
	}

	// add secret mounts
	for i, secret := range workspace.Spec.PodTemplate.Volumes.Secrets {
		secretVolume := corev1.Volume{
			Name: fmt.Sprintf("secret-volume-%d", i),
			VolumeSource: corev1.VolumeSource{
				Secret: &corev1.SecretVolumeSource{
					SecretName:  secret.SecretName,
					DefaultMode: secret.DefaultMode,
				},
			},
		}
		secretVolumeMount := corev1.VolumeMount{
			Name:      secretVolume.Name,
			MountPath: secret.MountPath,
		}
		if seenVolumeNames[secretVolume.Name] {
			// silently skip duplicate volume names
			// NOTE: should not be possible because data volumes use a different name structure
			continue
		}
		if seenVolumeMountPaths[secretVolumeMount.MountPath] {
			// silently skip duplicate mount paths
			continue
		}
		seenVolumeNames[secretVolume.Name] = true
		seenVolumeMountPaths[secretVolumeMount.MountPath] = true
		volumes = append(volumes, secretVolume)
		volumeMounts = append(volumeMounts, secretVolumeMount)
	}

	// add extra volumes
	for _, extraVolume := range workspaceKind.Spec.PodTemplate.PodSpec.ExtraVolumes {
		if seenVolumeNames[extraVolume.Name] {
			// silently skip duplicate volume names
			continue
		}
		volumes = append(volumes, extraVolume)
		seenVolumeNames[extraVolume.Name] = true
	}

	// add extra volumeMounts
	for _, extraVolumeMount := range workspaceKind.Spec.PodTemplate.PodSpec.MainContainer.ExtraVolumeMounts {
		if seenVolumeMountPaths[extraVolumeMount.MountPath] {
			// silently skip duplicate mount paths
			continue
		}
		if !seenVolumeNames[extraVolumeMount.Name] {
			// silently skip mount paths that reference non-existent volume names
			continue
		}
		volumeMounts = append(volumeMounts, extraVolumeMount)
		seenVolumeMountPaths[extraVolumeMount.MountPath] = true
	}

	// generate StatefulSet
	statefulSet := &appsv1.StatefulSet{
		ObjectMeta: metav1.ObjectMeta{
			GenerateName: namePrefix,
			Namespace:    workspace.Namespace,
			Annotations:  stsAnnotations,
			// NOTE: the controller-managed labels take precedence over the admin-provided ones
			Labels: labels.Merge(
				stsLabels,
				map[string]string{
					workspaceNameLabel: workspace.Name,
				},
			),
		},
		Spec: appsv1.StatefulSetSpec{
			Replicas: &replicas,
			Selector: &metav1.LabelSelector{
				MatchLabels: map[string]string{
					workspaceNameLabel:     workspace.Name,
					workspaceSelectorLabel: workspace.Name,
				},
			},
			Template: corev1.PodTemplateSpec{
				ObjectMeta: metav1.ObjectMeta{
					Annotations: podAnnotations,
					Labels: labels.Merge(
						podLabels,
						map[string]string{
							workspaceNameLabel:     workspace.Name,
							workspaceSelectorLabel: workspace.Name,
						},
					),
				},
				Spec: corev1.PodSpec{
					Affinity: podConfigSpec.Affinity,
					Containers: []corev1.Container{
						{
							Name:            workspacePodTemplateContainerName,
							Image:           imageConfigSpec.Image,
							ImagePullPolicy: imagePullPolicy,
							Ports:           containerPorts,
							ReadinessProbe:  readinessProbe,
							LivenessProbe:   livenessProbe,
							StartupProbe:    startupProbe,
							SecurityContext: workspaceKind.Spec.PodTemplate.PodSpec.MainContainer.SecurityContext,
							VolumeMounts:    volumeMounts,
							Env:             containerEnv,
							Resources:       containerResources,
						},
					},
					NodeSelector:       podConfigSpec.NodeSelector,
					SchedulerName:      schedulerName,
					SecurityContext:    workspaceKind.Spec.PodTemplate.PodSpec.SecurityContext,
					ServiceAccountName: serviceAccount.Name,
					Tolerations:        podConfigSpec.Tolerations,
					Volumes:            volumes,
				},
			},
			UpdateStrategy: appsv1.StatefulSetUpdateStrategy{
				// NOTE: we use the legacy "OnDelete" update strategy so that the StatefulSet will never delete a pod
				//       during a template update. this behavior is important so that we manage the update lifecycle of the Pod,
				//       to support features like pausing and resuming and pre-stop actions.
				Type: appsv1.OnDeleteStatefulSetStrategyType,
			},
		},
	}

	return statefulSet, nil
}

// generateContainerEnv combines the WorkspaceKind-level extraEnv with the extraEnv of the
// selected podConfig, then renders the Go templates in each resulting EnvVar value.
//
// The result starts with the WorkspaceKind-level variables, in their declared order. Then, for each
// podConfig variable:
//   - if a variable with the same name already exists, its definition is replaced, but it keeps its
//     position (Kubernetes only expands `$(VAR_NAME)` references to EARLIER variables, so keeping
//     the position avoids changing which references resolve);
//   - otherwise, it is appended to the end, in its declared order.
func generateContainerEnv(
	wskExtraEnv []corev1.EnvVar,
	podConfigExtraEnv []corev1.EnvVar,
	httpPathPrefixFunc func(kubefloworgv1beta1.PortId) string,
) ([]corev1.EnvVar, error) {
	mergedEnv := make([]corev1.EnvVar, 0, len(wskExtraEnv)+len(podConfigExtraEnv))
	envIndexByName := make(map[string]int, len(wskExtraEnv)+len(podConfigExtraEnv))

	for _, env := range wskExtraEnv {
		envCopy := *env.DeepCopy()
		envIndexByName[envCopy.Name] = len(mergedEnv)
		mergedEnv = append(mergedEnv, envCopy)
	}

	for _, env := range podConfigExtraEnv {
		envCopy := *env.DeepCopy()
		if idx, exists := envIndexByName[envCopy.Name]; exists {
			mergedEnv[idx] = envCopy
		} else {
			envIndexByName[envCopy.Name] = len(mergedEnv)
			mergedEnv = append(mergedEnv, envCopy)
		}
	}

	for i := range mergedEnv {
		if mergedEnv[i].Value != "" {
			rawValue := mergedEnv[i].Value
			outValue, err := helper.RenderGoTemplate(rawValue, httpPathPrefixFunc)
			if err != nil {
				return nil, fmt.Errorf("failed to render extraEnv %q: %w", mergedEnv[i].Name, err)
			}
			mergedEnv[i].Value = outValue
		}
	}

	return mergedEnv, nil
}

// generateService generates a Service for a Workspace
func generateService(workspace *kubefloworgv1beta1.Workspace, workspaceKind *kubefloworgv1beta1.WorkspaceKind, imageConfigSpec kubefloworgv1beta1.ImageConfigSpec) (*corev1.Service, error) {
	// generate name prefix
	namePrefix := generateNamePrefix(workspace.Name, maxServiceNameLength)

	// generate helper maps for podtemplate ports
	podTemplatePortsIdMap := make(map[kubefloworgv1beta1.PortId]kubefloworgv1beta1.WorkspaceKindPort)
	for _, port := range workspaceKind.Spec.PodTemplate.Ports {
		podTemplatePortsIdMap[port.Id] = port
	}

	// generate service ports
	servicePorts := make([]corev1.ServicePort, len(imageConfigSpec.Ports))
	seenPorts := make(map[int32]bool)
	for i, port := range imageConfigSpec.Ports {
		if seenPorts[port.Port] {
			return nil, fmt.Errorf("duplicate port number %d in imageConfig", port.Port)
		}
		wskPort, ok := podTemplatePortsIdMap[port.Id]
		if !ok {
			return nil, fmt.Errorf("port with id %q not found in workspaceKind", port.Id)
		}
		switch wskPort.Protocol {
		case kubefloworgv1beta1.ImagePortProtocolHTTP:
			servicePorts[i] = corev1.ServicePort{
				Name:        string(port.Id),
				TargetPort:  intstr.FromInt32(port.Port),
				Port:        port.Port,
				Protocol:    corev1.ProtocolTCP,
				AppProtocol: new("http"),
			}
		default:
			return nil, fmt.Errorf("unsupported protocol %q for port with id %q", wskPort.Protocol, port.Id)
		}
		seenPorts[port.Port] = true
	}

	// generate Service
	service := &corev1.Service{
		ObjectMeta: metav1.ObjectMeta{
			GenerateName: namePrefix,
			Namespace:    workspace.Namespace,
			Labels: map[string]string{
				workspaceNameLabel: workspace.Name,
			},
		},
		//
		// NOTE: if you add new fields, ensure they are reflected in `helper.CopyServiceFields()`
		//
		Spec: corev1.ServiceSpec{
			Ports: servicePorts,
			Selector: map[string]string{
				workspaceNameLabel:     workspace.Name,
				workspaceSelectorLabel: workspace.Name,
			},
			Type: corev1.ServiceTypeClusterIP,
		},
	}

	return service, nil
}

// generateVirtualServiceHTTPRoute creates an HTTPRoute for a given port configuration
func (r *WorkspaceReconciler) generateVirtualServiceHTTPRoute(
	workspace *kubefloworgv1beta1.Workspace,
	service *corev1.Service,
	imageConfigPort kubefloworgv1beta1.ImagePort,
	podTemplatePort kubefloworgv1beta1.WorkspaceKindPort,
	httpPathPrefixFunc func(kubefloworgv1beta1.PortId) string,
) (*networkingv1.HTTPRoute, error) {

	// generate the match URI prefix
	matchUriPrefix := getWorkspaceConnectPath(workspace.Namespace, workspace.Name, imageConfigPort.Id)

	// determine rewrite configuration
	//  - when removePathPrefix is true, rewrite the matched prefix to "/" so the
	//    upstream receives the path with the connect prefix stripped
	var httpRouteRewrite *networkingv1.HTTPRewrite
	if podTemplatePort.HTTPProxy != nil && ptr.Deref(podTemplatePort.HTTPProxy.RemovePathPrefix, false) {
		httpRouteRewrite = &networkingv1.HTTPRewrite{
			Uri: "/",
		}
	}

	// determine headers configuration
	var httpRouteHeaders *networkingv1.Headers
	if podTemplatePort.HTTPProxy != nil && podTemplatePort.HTTPProxy.RequestHeaders != nil {
		var setHeaders map[string]string
		if podTemplatePort.HTTPProxy.RequestHeaders.Set != nil {
			setHeaders = make(map[string]string, len(podTemplatePort.HTTPProxy.RequestHeaders.Set))
			for k, v := range podTemplatePort.HTTPProxy.RequestHeaders.Set {
				rendered, err := helper.RenderGoTemplate(v, httpPathPrefixFunc)
				if err != nil {
					return nil, fmt.Errorf("failed to render requestHeaders.set %q: %w", k, err)
				}
				setHeaders[k] = rendered
			}
		}

		var addHeaders map[string]string
		if podTemplatePort.HTTPProxy != nil && podTemplatePort.HTTPProxy.RequestHeaders.Add != nil {
			addHeaders = make(map[string]string, len(podTemplatePort.HTTPProxy.RequestHeaders.Add))
			for k, v := range podTemplatePort.HTTPProxy.RequestHeaders.Add {
				rendered, err := helper.RenderGoTemplate(v, httpPathPrefixFunc)
				if err != nil {
					return nil, fmt.Errorf("failed to render requestHeaders.add %q: %w", k, err)
				}
				addHeaders[k] = rendered
			}
		}

		httpRouteHeaders = &networkingv1.Headers{
			Request: &networkingv1.Headers_HeaderOperations{
				Set:    setHeaders,
				Add:    addHeaders,
				Remove: podTemplatePort.HTTPProxy.RequestHeaders.Remove,
			},
		}
	}

	// construct the HTTPRoute with all fields
	httpRoute := &networkingv1.HTTPRoute{
		Headers: httpRouteHeaders,
		Rewrite: httpRouteRewrite,
		Match: []*networkingv1.HTTPMatchRequest{
			{
				Uri: &networkingv1.StringMatch{
					MatchType: &networkingv1.StringMatch_Prefix{
						Prefix: matchUriPrefix,
					},
				},
			},
		},
		Route: []*networkingv1.HTTPRouteDestination{
			{
				Destination: &networkingv1.Destination{
					Host: fmt.Sprintf("%s.%s.svc.%s", service.Name, service.Namespace, r.Config.ClusterDomain),
					Port: &networkingv1.PortSelector{
						Number: uint32(imageConfigPort.Port), //nolint:gosec
					},
				},
			},
		},
	}

	return httpRoute, nil
}

// generateVirtualService generates a VirtualService for a Workspace
func (r *WorkspaceReconciler) generateVirtualService(workspace *kubefloworgv1beta1.Workspace, workspaceKind *kubefloworgv1beta1.WorkspaceKind, service *corev1.Service, imageConfigSpec kubefloworgv1beta1.ImageConfigSpec) (*istiov1.VirtualService, error) {
	// NOTE: the name prefix is used to generate a unique name for the VirtualService
	namePrefix := generateNamePrefix(workspace.Name, maxVirtualServiceNameLength)

	currentPodTemplatePortsMap := make(map[kubefloworgv1beta1.PortId]kubefloworgv1beta1.WorkspaceKindPort)
	for _, port := range workspaceKind.Spec.PodTemplate.Ports {
		currentPodTemplatePortsMap[port.Id] = port
	}

	imageConfigPortsMap := make(map[kubefloworgv1beta1.PortId]kubefloworgv1beta1.ImagePort)
	for _, port := range imageConfigSpec.Ports {
		imageConfigPortsMap[port.Id] = port
	}

	httpPathPrefixFunc := func(portId kubefloworgv1beta1.PortId) string {
		port, ok := imageConfigPortsMap[portId]
		if ok {
			return getWorkspaceConnectPath(workspace.Namespace, workspace.Name, port.Id)
		} else {
			return ""
		}
	}

	httpRoutes := []*networkingv1.HTTPRoute{}
	for _, imageConfigPort := range imageConfigSpec.Ports {
		// silently ignore port ids not defined in the workspace kind
		// NOTE: this should not be possible as the webhook blocks undefined ports
		if _, exists := currentPodTemplatePortsMap[imageConfigPort.Id]; !exists {
			continue
		}

		podTemplatePort := currentPodTemplatePortsMap[imageConfigPort.Id]

		// Additional Cases would be added for SSH, etc.
		switch podTemplatePort.Protocol { //nolint:gocritic
		case kubefloworgv1beta1.ImagePortProtocolHTTP:
			httpRoute, err := r.generateVirtualServiceHTTPRoute(workspace, service, imageConfigPort, podTemplatePort, httpPathPrefixFunc)
			if err != nil {
				return nil, err
			}
			httpRoutes = append(httpRoutes, httpRoute)
		}
	}

	virtualService := &istiov1.VirtualService{
		ObjectMeta: metav1.ObjectMeta{
			GenerateName: namePrefix,
			Namespace:    workspace.Namespace,
			Labels: map[string]string{
				workspaceNameLabel: workspace.Name,
			},
		},
		Spec: networkingv1.VirtualService{
			Gateways: []string{r.Config.IstioGateway},
			Hosts:    []string{r.Config.IstioHosts},
			Http:     httpRoutes,
		},
	}

	return virtualService, nil
}

// generateWorkspaceStatus generates a WorkspaceStatus for a Workspace
func (r *WorkspaceReconciler) generateWorkspaceStatus(ctx context.Context, log logr.Logger, workspace *kubefloworgv1beta1.Workspace, pod *corev1.Pod, statefulSet *appsv1.StatefulSet, serviceAccount *corev1.ServiceAccount) (kubefloworgv1beta1.WorkspaceStatus, ctrl.Result, error) {
	// NOTE: some fields are populated before this function is called,
	//       including `status.pendingRestart` and `status.podTemplateOptions`
	status := workspace.Status

	// if workspace is paused, update the `status.pauseTime`
	// NOTE: when the workspace is not paused, the pauseTime should be 0
	workspacePaused := workspace.Spec.Paused
	if workspacePaused {
		if status.PauseTime == 0 {
			status.PauseTime = metav1.Now().UnixMilli()
		}
	} else {
		if status.PauseTime != 0 {
			status.PauseTime = 0
		}
	}

	// populate the pod information
	// NOTE: the ServiceAccount name is set outside `generateWorkspacePodStatus()` because it is
	//       known even when the Pod does not exist yet (e.g. while the Workspace is paused)
	status.PodTemplatePod = generateWorkspacePodStatus(pod)
	if serviceAccount != nil {
		status.PodTemplatePod.ServiceAccountName = serviceAccount.Name
	}
	status.PodTemplateStatefulSet = generateWorkspaceStatefulSetStatus(statefulSet)

	// populate the workspace state and state message
	// NOTE: sometimes the result will indicate that the reconciliation should be re-queued,
	//       like for conflicts, or when we need to wait for something to happen (STS generation observed by Kubernetes, pod creation, etc.)
	workspaceState, workspaceStateMessage, result, err := r.generateWorkspaceState(ctx, log, workspacePaused, statefulSet, pod)
	if err != nil {
		return status, ctrl.Result{}, err
	}
	status.State = workspaceState
	status.StateMessage = workspaceStateMessage

	recordRunningTransition(&status, workspace.Status.State, workspaceState)

	return status, result, nil
}

// recordRunningTransition records the transition of a Workspace into the Running state
// (or when Running with an uninitialized lastRunningTime), setting status.LastRunningTime and
// clearing any stale status.Activity.
//
//   - used to compute the running duration for the `minRunningSeconds` activity guard
//   - only advanced on a transition INTO the Running state, so it reflects the start of
//     the current continuous Running period
//   - reset status.Activity on transition into Running so stale activity from a previous
//     run does not cause an immediate pause when a paused Workspace is restarted
func recordRunningTransition(status *kubefloworgv1beta1.WorkspaceStatus, currentState, newState kubefloworgv1beta1.WorkspaceState) {
	if newState != kubefloworgv1beta1.WorkspaceStateRunning {
		return
	}
	if currentState != kubefloworgv1beta1.WorkspaceStateRunning || status.LastRunningTime == 0 {
		status.LastRunningTime = metav1.Now().UnixMilli()
		status.Activity = kubefloworgv1beta1.WorkspaceActivity{}
	}
}

// generateWorkspacePodStatus generates a WorkspacePodStatus for a Pod
func generateWorkspacePodStatus(pod *corev1.Pod) kubefloworgv1beta1.WorkspacePodStatus {
	podStatus := kubefloworgv1beta1.WorkspacePodStatus{}

	// return an empty status if the Pod is nil
	if pod == nil {
		return podStatus
	}

	// populate the name
	podStatus.Name = pod.Name

	// populate the UID
	podStatus.UID = pod.UID

	// populate the node name
	podStatus.NodeName = pod.Spec.NodeName

	// populate the containers
	containers := make([]kubefloworgv1beta1.WorkspacePodContainer, len(pod.Spec.Containers))
	for i, container := range pod.Spec.Containers {
		containers[i] = kubefloworgv1beta1.WorkspacePodContainer{
			Name: container.Name,
		}
	}
	podStatus.Containers = containers

	// populate the initContainers
	initContainers := make([]kubefloworgv1beta1.WorkspacePodContainer, len(pod.Spec.InitContainers))
	for i, container := range pod.Spec.InitContainers {
		initContainers[i] = kubefloworgv1beta1.WorkspacePodContainer{
			Name: container.Name,
		}
	}
	podStatus.InitContainers = initContainers

	return podStatus
}

// generateWorkspaceStatefulSetStatus generates a WorkspaceStatefulSetStatus for a StatefulSet
func generateWorkspaceStatefulSetStatus(sts *appsv1.StatefulSet) kubefloworgv1beta1.WorkspaceStatefulSetStatus {
	stsStatus := kubefloworgv1beta1.WorkspaceStatefulSetStatus{}

	// return an empty status if the statefulset does not exist
	if sts == nil || sts.UID == "" {
		return stsStatus
	}

	// populate the name
	stsStatus.Name = sts.Name

	// populate the UID
	stsStatus.UID = sts.UID

	return stsStatus
}

// getLastWarningEvent returns the most recent Warning Event involving the object with the given
// UID, or nil if there are none.
//
// NOTE: this works whether or not Events are cached (`--watch-warning-events`):
//   - when they are cached, the field selector is resolved against the `IndexEventInvolvedObjectUidField`
//     cache index, and no API call is made
//   - when they are not cached, the field selector is sent to the API server as a real
//     `involvedObject.uid` field selector, scoped to a single namespace
//
// The read only happens for Workspaces that are not yet Running, so healthy Workspaces never pay
// for it in either mode.
func (r *WorkspaceReconciler) getLastWarningEvent(ctx context.Context, namespace string, uid types.UID) (*corev1.Event, error) {
	events := &corev1.EventList{}
	listOpts := &client.ListOptions{
		FieldSelector: fields.OneTermEqualSelector(helper.IndexEventInvolvedObjectUidField, string(uid)),
		Namespace:     namespace,
	}
	if err := r.List(ctx, events, listOpts); err != nil {
		return nil, err
	}

	// NOTE: the cached Events are already filtered to Warning types, but the uncached ones are not,
	//       so we always have to check the type here
	var lastWarningEvent *corev1.Event
	for i, event := range events.Items {
		if event.Type != corev1.EventTypeWarning {
			continue
		}
		if lastWarningEvent == nil || lastWarningEvent.LastTimestamp.Time.Before(event.LastTimestamp.Time) {
			lastWarningEvent = &events.Items[i]
		}
	}

	return lastWarningEvent, nil
}

// generateWorkspaceState gets current state and stateMessage for a Workspace
func (r *WorkspaceReconciler) generateWorkspaceState(ctx context.Context, log logr.Logger, paused bool, statefulSet *appsv1.StatefulSet, pod *corev1.Pod) (kubefloworgv1beta1.WorkspaceState, string, ctrl.Result, error) {
	state := kubefloworgv1beta1.WorkspaceStateUnknown
	stateMessage := stateMsgUnknown

	if statefulSet == nil {
		// STATUS: Unknown
		// NOTE: this should not be possible because we create the StatefulSet before calling this function
		return state, stateMessage, ctrl.Result{RequeueAfter: 5 * time.Minute}, nil
	}

	// STATUS: Pending (kubernetes might not have processed StatefulSet)
	if statefulSet.Generation != statefulSet.Status.ObservedGeneration {
		return kubefloworgv1beta1.WorkspaceStatePending,
			stateMsgPendingStatefulSetReconcile,
			ctrl.Result{RequeueAfter: 5 * time.Second},
			nil
	}

	// cases where the Pod does not exist
	if pod == nil {
		// STATUS: Paused
		if paused {
			state = kubefloworgv1beta1.WorkspaceStatePaused
			stateMessage = stateMsgPaused
			return state, stateMessage, ctrl.Result{}, nil
		}

		// there might be StatefulSet events
		lastStsWarningEvent, err := r.getLastWarningEvent(ctx, statefulSet.Namespace, statefulSet.UID)
		if err != nil {
			log.Error(err, "failed to get last StatefulSet warning event", "statefulSet", statefulSet.Name)
			return state, stateMessage, ctrl.Result{}, err
		}

		// STATUS: Error (StatefulSet warning event)
		if lastStsWarningEvent != nil {
			state = kubefloworgv1beta1.WorkspaceStateError
			stateMessage = fmt.Sprintf(stateMsgErrorStatefulSetWarningEvent, lastStsWarningEvent.Message)
			return state, stateMessage, ctrl.Result{}, nil
		}

		// STATUS: Pending
		// NOTE: this is to avoid a race condition where the STS Event that indicates why the Pod
		//       has not been created does not exist yet, or is not in our cache.
		state = kubefloworgv1beta1.WorkspaceStatePending
		stateMessage = stateMsgPendingPodCreate
		return state, stateMessage, ctrl.Result{RequeueAfter: 15 * time.Second}, nil
	}

	// STATUS: Terminating (pod is being deleted)
	if pod.GetDeletionTimestamp() != nil {
		state = kubefloworgv1beta1.WorkspaceStateTerminating
		stateMessage = stateMsgTerminating
		return state, stateMessage, ctrl.Result{RequeueAfter: 5 * time.Second}, nil
	}

	// STATUS: Pending (waiting for pod update)
	if pod.Labels[appsv1.StatefulSetRevisionLabel] != statefulSet.Status.UpdateRevision {
		state = kubefloworgv1beta1.WorkspaceStatePending
		stateMessage = stateMsgPendingPodUpdate
		return state, stateMessage, ctrl.Result{RequeueAfter: 5 * time.Second}, nil
	}

	// get the pod phase
	// https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/#pod-phase
	podPhase := pod.Status.Phase

	// get the pod conditions
	// https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/#pod-conditions
	var podScheduledCondition corev1.PodCondition
	var podReadyCondition corev1.PodCondition
	for _, condition := range pod.Status.Conditions {
		switch condition.Type { //nolint:exhaustive
		case corev1.PodScheduled:
			podScheduledCondition = condition
		case corev1.PodReady:
			podReadyCondition = condition
		}
	}

	// unpack the pod conditions
	podScheduled := podScheduledCondition.Status == corev1.ConditionTrue
	podReady := podReadyCondition.Status == corev1.ConditionTrue

	// STATUS: Error (pod conditions)
	if !podScheduled {
		switch podScheduledCondition.Reason {
		case corev1.PodReasonUnschedulable:
			state = kubefloworgv1beta1.WorkspaceStateError
			stateMessage = fmt.Sprintf(stateMsgErrorPodUnschedulable, podScheduledCondition.Message)
			return state, stateMessage, ctrl.Result{}, nil
		case corev1.PodReasonSchedulingGated:
			state = kubefloworgv1beta1.WorkspaceStateError
			stateMessage = fmt.Sprintf(stateMsgErrorPodSchedulingGate, podScheduledCondition.Message)
			return state, stateMessage, ctrl.Result{}, nil
		case corev1.PodReasonSchedulerError:
			state = kubefloworgv1beta1.WorkspaceStateError
			stateMessage = fmt.Sprintf(stateMsgErrorPodSchedulerError, podScheduledCondition.Message)
			return state, stateMessage, ctrl.Result{}, nil
		}
	}

	// STATUS: Running
	if podPhase == corev1.PodRunning && podReady {
		state = kubefloworgv1beta1.WorkspaceStateRunning
		stateMessage = stateMsgRunning
		return state, stateMessage, ctrl.Result{}, nil
	}

	// get container status
	// https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/#container-states
	var containerStatus corev1.ContainerStatus
	for _, container := range pod.Status.ContainerStatuses {
		if container.Name == workspacePodTemplateContainerName {
			containerStatus = container
			break
		}
	}

	// get the container state
	containerState := containerStatus.State

	// STATUS: Error (container state)
	if containerState.Waiting != nil {
		if containerState.Waiting.Reason == "CrashLoopBackOff" {
			state = kubefloworgv1beta1.WorkspaceStateError
			stateMessage = fmt.Sprintf(stateMsgErrorContainerCrashLoopBackOff, containerState.Waiting.Message)
			return state, stateMessage, ctrl.Result{}, nil
		}
		if containerState.Waiting.Reason == "ImagePullBackOff" {
			state = kubefloworgv1beta1.WorkspaceStateError
			stateMessage = fmt.Sprintf(stateMsgErrorContainerImagePullBackOff, containerState.Waiting.Message)
			return state, stateMessage, ctrl.Result{}, nil
		}
	}

	// there might be Pod events (e.g. for missing volumes)
	lastPodWarningEvent, err := r.getLastWarningEvent(ctx, pod.Namespace, pod.UID)
	if err != nil {
		log.Error(err, "failed to get last Pod warning event", "pod", pod.Name)
		return state, stateMessage, ctrl.Result{}, err
	}

	// STATUS: Error (Pod warning event)
	if lastPodWarningEvent != nil {
		state = kubefloworgv1beta1.WorkspaceStateError
		stateMessage = fmt.Sprintf(stateMsgErrorPodWarningEvent, lastPodWarningEvent.Message)
		return state, stateMessage, ctrl.Result{}, nil
	}

	// STATUS: Pending
	// NOTE: this is to avoid a race condition where the Event that indicates why the Pod
	//       is pending has not been created, or is not in our cache.
	if podPhase == corev1.PodPending {
		state = kubefloworgv1beta1.WorkspaceStatePending
		stateMessage = stateMsgPendingPodPending
		return state, stateMessage, ctrl.Result{RequeueAfter: 15 * time.Second}, nil
	}

	// STATUS: Pending (Pod running but not ready)
	if podPhase == corev1.PodRunning && !podReady {
		state = kubefloworgv1beta1.WorkspaceStatePending
		stateMessage = fmt.Sprintf(stateMsgPendingPodRunningNotReady, podReadyCondition.Message)
		return state, stateMessage, ctrl.Result{RequeueAfter: 60 * time.Second}, nil
	}

	// STATUS: Error (Pod is failed)
	if podPhase == corev1.PodFailed {
		state = kubefloworgv1beta1.WorkspaceStateError
		stateMessage = stateMsgErrorPodFailedPhase
		return state, stateMessage, ctrl.Result{}, nil
	}

	// STATUS: Unknown
	// NOTE: we continue to requeue all workspaces in Unknown state to avoid race conditions that get us stuck in Unknown
	return state, stateMessage, ctrl.Result{RequeueAfter: 5 * time.Minute}, nil
}
