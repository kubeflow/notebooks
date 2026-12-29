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
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	kubefloworgv1beta1 "github.com/kubeflow/notebooks/workspaces/controller/api/v1beta1"
	corev1 "k8s.io/api/core/v1"
	storagev1 "k8s.io/api/storage/v1"
	apierrors "k8s.io/apimachinery/pkg/api/errors"
	apivalidation "k8s.io/apimachinery/pkg/api/validation"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	v1validation "k8s.io/apimachinery/pkg/apis/meta/v1/validation"
	"k8s.io/apimachinery/pkg/util/validation"
	"k8s.io/apimachinery/pkg/util/validation/field"
	"sigs.k8s.io/controller-runtime/pkg/client"

	modelsCommon "github.com/kubeflow/notebooks/workspaces/backend/internal/models/common"
)

// InternalValidationError is an error type that represents validation errors which are INTERNAL to our service (i.e. not directly from Kubernetes API server).
type InternalValidationError struct {
	FieldErrors field.ErrorList `json:"validation_errors"`
}

func (e *InternalValidationError) Error() string {
	// since we are wrapping field.ErrorList, we use its ToAggregate method
	// to get a single error message that combines all field errors
	aggregate := e.FieldErrors.ToAggregate()
	if aggregate == nil {
		return "validation error"
	}
	return aggregate.Error()
}

// NewInternalValidationError creates a new InternalValidationError from a field.ErrorList.
func NewInternalValidationError(fieldErrors field.ErrorList) *InternalValidationError {
	return &InternalValidationError{
		FieldErrors: fieldErrors,
	}
}

// IsInternalValidationError checks if an error is an InternalValidationError.
func IsInternalValidationError(err error) bool {
	var validationErr *InternalValidationError
	return errors.As(err, &validationErr)
}

// FieldErrorsFromInternalValidationError extracts field errors from an InternalValidationError.
func FieldErrorsFromInternalValidationError(err error) field.ErrorList {
	if validationErr, ok := errors.AsType[*InternalValidationError](err); ok {
		return validationErr.FieldErrors
	}
	return nil
}

// StatusCausesFromAPIStatus extracts status causes from a Kubernetes apierrors.APIStatus error.
// NOTE: we use this to convert them to our own validation/conflict error format.
func StatusCausesFromAPIStatus(err error) []metav1.StatusCause {
	// ensure this is an APIStatus error
	var statusErr apierrors.APIStatus
	if status, ok := err.(apierrors.APIStatus); ok || errors.As(err, &status) {
		statusErr = status
	} else {
		return nil
	}

	// only attempt to extract causes if the status has details
	errStatus := statusErr.Status()
	if errStatus.Details == nil {
		return nil
	}

	return errStatus.Details.Causes
}

// IsResourceQuotaError checks if the Kubernetes API server rejected a request because of a ResourceQuota.
// Either the request exceeds the quota, or the usage of a new quota has not been calculated yet.
// NOTE: these errors have no specific reason or cause, only the message tells them from
// other "forbidden" errors, such as missing RBAC permissions of the backend itself.
func IsResourceQuotaError(err error) bool {
	if !apierrors.IsForbidden(err) {
		return false
	}
	msg := err.Error()
	return strings.Contains(msg, "exceeded quota: ") || strings.Contains(msg, "status unknown for quota: ")
}

// ValidateFieldIsNotEmpty validates a field is not empty.
func ValidateFieldIsNotEmpty(path *field.Path, value string) field.ErrorList {
	var errs field.ErrorList

	if value == "" {
		errs = append(errs, field.Required(path, ""))
	}

	return errs
}

// ValidateFieldIsDNS1123Subdomain validates a field contains an RCF 1123 DNS subdomain.
// USED FOR:
//   - names of: Workspaces, WorkspaceKinds, Secrets, etc.
func ValidateFieldIsDNS1123Subdomain(path *field.Path, value string) field.ErrorList {
	var errs field.ErrorList

	if value == "" {
		errs = append(errs, field.Required(path, ""))
	} else {
		failures := validation.IsDNS1123Subdomain(value)
		if len(failures) > 0 {
			errs = append(errs, field.Invalid(path, value, strings.Join(failures, "; ")))
		}
	}

	return errs
}

// ValidateWorkspaceName validates a field contains a valid Workspace name.
var ValidateWorkspaceName = ValidateFieldIsDNS1123Label

// ValidateWorkspaceKindName validates a field contains a valid WorkspaceKind name.
var ValidateWorkspaceKindName = ValidateFieldIsDNS1123Label

// ValidateWorkspaceKindGVK validates the provided apiVersion and kind are for a WorkspaceKind.
func ValidateWorkspaceKindGVK(apiVersion, kind string) field.ErrorList {
	var errs field.ErrorList

	// validate apiVersion
	apiVersionPath := field.NewPath("apiVersion")
	if apiVersion == "" {
		errs = append(errs, field.Required(apiVersionPath, ""))
	} else {
		expectedApiVersion := kubefloworgv1beta1.GroupVersion.String()
		if apiVersion != expectedApiVersion {
			errs = append(errs, field.Invalid(apiVersionPath, apiVersion, "invalid apiVersion for a WorkspaceKind"))
		}
	}

	// validate kind
	kindPath := field.NewPath("kind")
	if kind == "" {
		errs = append(errs, field.Required(kindPath, ""))
	} else {
		expectedKind := "WorkspaceKind"
		if kind != expectedKind {
			errs = append(errs, field.Invalid(kindPath, kind, "invalid kind for a WorkspaceKind"))
		}
	}

	return errs
}

// ValidateKubernetesSecretName validates a field contains a valid Kubernetes Secret name.
var ValidateKubernetesSecretName = ValidateFieldIsDNS1123Subdomain

// ValidateKubernetesSecretIsMountable validates a field contains a valid Kubernetes Secret which exists and has the mountable label.
func ValidateKubernetesSecretIsMountable(ctx context.Context, k8sClient client.Client, path *field.Path, namespace, value string) (field.ErrorList, error) {
	var errs field.ErrorList

	secretName := value

	// get the Secret
	secret := &corev1.Secret{}
	if err := k8sClient.Get(ctx, client.ObjectKey{Namespace: namespace, Name: secretName}, secret); err != nil {
		if apierrors.IsNotFound(err) {
			errDetail := fmt.Sprintf("Secret %q not found in namespace %q", secretName, namespace)
			errs = append(errs, field.Invalid(path, secretName, errDetail))
		} else {
			return nil, err
		}
	}

	// if the secret exists, check if it has the mountable label
	if secret.UID != "" && secret.Labels[modelsCommon.LabelCanMount] != "true" {
		errDetail := fmt.Sprintf("Secret %q in namespace %q is not labeled with %s=true", secretName, namespace, modelsCommon.LabelCanMount)
		errs = append(errs, field.Forbidden(path, errDetail))
	}

	return errs, nil
}

// ValidateKubernetesPVCName validates a field contains a valid Kubernetes PersistentVolumeClaim name.
var ValidateKubernetesPVCName = ValidateFieldIsDNS1123Subdomain

// ValidateKubernetesPVCIsMountable validates a field contains a valid Kubernetes PersistentVolumeClaim which exists and has the mountable label.
func ValidateKubernetesPVCIsMountable(ctx context.Context, k8sClient client.Client, path *field.Path, namespace, value string) (field.ErrorList, error) {
	var errs field.ErrorList

	pvcName := value

	// get the PVC
	pvc := &corev1.PersistentVolumeClaim{}
	if err := k8sClient.Get(ctx, client.ObjectKey{Namespace: namespace, Name: pvcName}, pvc); err != nil {
		if apierrors.IsNotFound(err) {
			errDetail := fmt.Sprintf("PersistentVolumeClaim %q not found in namespace %q", pvcName, namespace)
			errs = append(errs, field.Invalid(path, pvcName, errDetail))
		} else {
			return nil, err
		}
	}

	// if the PVC exists, check if it has the mountable label
	if pvc.UID != "" && pvc.Labels[modelsCommon.LabelCanMount] != "true" {
		errDetail := fmt.Sprintf("PersistentVolumeClaim %q in namespace %q is not labeled with %s=true", pvcName, namespace, modelsCommon.LabelCanMount)
		errs = append(errs, field.Forbidden(path, errDetail))
	}

	return errs, nil
}

// ValidateKubernetesStorageClassName validates a field contains a valid Kubernetes StorageClass name.
var ValidateKubernetesStorageClassName = ValidateFieldIsDNS1123Subdomain

// ValidateKubernetesStorageClassIsUsable validates a field contains a valid Kubernetes StorageClass which exists and has the usable label.
func ValidateKubernetesStorageClassIsUsable(ctx context.Context, k8sClient client.Client, path *field.Path, value string) (field.ErrorList, error) {
	var errs field.ErrorList

	storageClassName := value

	// get the StorageClass
	sc := &storagev1.StorageClass{}
	if err := k8sClient.Get(ctx, client.ObjectKey{Name: storageClassName}, sc); err != nil {
		if apierrors.IsNotFound(err) {
			errDetail := fmt.Sprintf("StorageClass %q not found", storageClassName)
			errs = append(errs, field.Invalid(path, storageClassName, errDetail))
		} else {
			return nil, err
		}
	}

	// if the storage class exists, check if it has the usable label
	if sc.UID != "" && sc.Labels[modelsCommon.LabelCanUse] != "true" {
		errDetail := fmt.Sprintf("StorageClass %q is not labeled with %s=true", storageClassName, modelsCommon.LabelCanUse)
		errs = append(errs, field.Forbidden(path, errDetail))
	}

	return errs, nil
}

// ValidateFieldIsDNS1123Label validates a field contains an RCF 1123 DNS label.
// USED FOR:
//   - names of: Namespaces, Services, Containers, etc.
func ValidateFieldIsDNS1123Label(path *field.Path, value string) field.ErrorList {
	var errs field.ErrorList

	if value == "" {
		errs = append(errs, field.Required(path, ""))
	} else {
		failures := validation.IsDNS1123Label(value)
		if len(failures) > 0 {
			errs = append(errs, field.Invalid(path, value, strings.Join(failures, "; ")))
		}
	}

	return errs
}

// ValidateKubernetesNamespaceName validates a field contains a valid Kubernetes Namespace name.
var ValidateKubernetesNamespaceName = ValidateFieldIsDNS1123Label

// ValidateKubernetesServicesName validates a field contains a valid Kubernetes Service name.
var ValidateKubernetesServicesName = ValidateFieldIsDNS1123Label

// ValidateKubernetesContainersName validates a field contains a valid Kubernetes container name.
var ValidateKubernetesContainersName = ValidateFieldIsDNS1123Label

// ValidateKubernetesAnnotations validates a map of Kubernetes annotations.
func ValidateKubernetesAnnotations(path *field.Path, annotations map[string]string) field.ErrorList {
	return apivalidation.ValidateAnnotations(annotations, path)
}

// ValidateKubernetesLabels validates a map of Kubernetes labels.
func ValidateKubernetesLabels(path *field.Path, labels map[string]string) field.ErrorList {
	return v1validation.ValidateLabels(labels, path)
}

// ValidateFieldIsConfigMapKey validates a field contains a valid key name.
// USED FOR:
//   - keys of: Secrets, ConfigMaps
func ValidateFieldIsConfigMapKey(path *field.Path, keyName string) field.ErrorList {
	var errs field.ErrorList //nolint:prealloc

	failures := validation.IsConfigMapKey(keyName)
	for _, failureMsg := range failures {
		errs = append(errs, field.Invalid(path, keyName, fmt.Sprintf("invalid key name: %s", failureMsg)))
	}

	return errs
}

// ValidateFieldIsSecretBase64Value validates a field contains a base64-encoded string which decodes to valid binary secret data.
// USED FOR:
//   - values of: Secrets.data, ConfigMaps.binaryData
func ValidateFieldIsSecretBase64Value(path *field.Path, value string) field.ErrorList {
	var errs field.ErrorList

	_, err := base64.StdEncoding.DecodeString(value)
	if err != nil {
		errs = append(errs, field.Invalid(path, value, err.Error()))
	}

	return errs
}

// ValidateFieldIsPositiveInt64 parses value as a base-10 int64 and validates it
// is a positive integer (> 0). On success it returns the parsed value and a nil
// error list.
func ValidateFieldIsPositiveInt64(path *field.Path, value string) (int64, field.ErrorList) {
	var errs field.ErrorList

	parsed, err := strconv.ParseInt(value, 10, 64)
	if err != nil || parsed <= 0 {
		errs = append(errs, field.Invalid(path, value, "must be a positive integer"))
		return 0, errs
	}

	return parsed, errs
}

// ValidateFieldIsBool parses value as a boolean. On success it returns the parsed
// value and a nil error list.
func ValidateFieldIsBool(path *field.Path, value string) (bool, field.ErrorList) {
	var errs field.ErrorList

	parsed, err := strconv.ParseBool(value)
	if err != nil {
		errs = append(errs, field.Invalid(path, value, "must be a boolean"))
		return false, errs
	}

	return parsed, errs
}

// ValidateFieldIsRFC3339Time parses value as an RFC3339 timestamp. On success it
// returns the parsed value and a nil error list.
func ValidateFieldIsRFC3339Time(path *field.Path, value string) (metav1.Time, field.ErrorList) {
	var errs field.ErrorList

	parsed, err := time.Parse(time.RFC3339, value)
	if err != nil {
		errs = append(errs, field.Invalid(path, value, "must be a valid RFC3339 timestamp"))
		return metav1.Time{}, errs
	}

	return metav1.NewTime(parsed), errs
}
