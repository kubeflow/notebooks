# Kubeflow Notebooks Threat Model

_Last reviewed: 2026-12-01_

This document describes the security model of Kubeflow Notebooks v2: what it protects, whom it
trusts, what it expects from the platform it is deployed on, and how an attacker might try to defeat
it.

It follows the [OpenSSF Threat Modeling guide][openssf-threat-modeling] (goals, actors, actions,
attack graphs) and uses STRIDE to enumerate threats.

It is intentionally high-level. To report a vulnerability, see [Reporting][sec-reporting].

## 1. Overview and scope

Kubeflow Notebooks lets users run interactive development environments as **Workspaces** on
Kubernetes. A cluster-scoped **WorkspaceKind** defines what a Workspace may look like (images, pod
configurations, ports); a namespaced **Workspace** selects options from one WorkspaceKind.

In scope (everything shipped in this repository):

- **Controller**: reconciles Workspaces and WorkspaceKinds, serves the validating admission
  webhooks, and creates the per-Workspace resources (StatefulSet, Service, ServiceAccount,
  RoleBindings, Istio VirtualService).
- **Backend**: REST API used by the frontend. It authenticates users from request headers set
  by the gateway and authorizes every request with a SubjectAccessReview.
- **Frontend**: static single-page web app running in the user's browser.
- **Workspace pods** created by the controller, and the shipped Kustomize manifests.

Out of scope, treated as external entities: the Kubernetes control plane, the Istio ingress gateway
and auth proxy (e.g. oauth2-proxy), the identity provider, Kubeflow Profiles, and container
registries. What this project expects from them is listed in [section 4][sec-assumptions].

**Terminology:**

- **Tenant**: a Kubernetes namespace (in Kubeflow, a Profile) and the users granted access to it. It
  is the unit of isolation between users.
- **Tenant Member**: a user holding the `kubeflow-workspaces-view`, `-edit` or `-admin` role in a
  Tenant (aggregated into Kubeflow's `kubeflow-view/edit/admin` roles).
- **Platform Administrator**: the cluster-admin-equivalent party who deploys Kubeflow Notebooks,
  configures the gateway and identity provider, and authors WorkspaceKinds.
- **Workspace Process**: any code running inside a Workspace's containers.

## 2. Data flow diagram and actions

```mermaid
flowchart LR
  browser(["User browser"])
  idp[("Identity provider")]

  subgraph TB1["TB1: Internet / cluster edge"]
    gw["Istio ingress gateway<br/>+ auth proxy"]
  end

  subgraph TB4["TB4: Notebooks system namespace"]
    fe["Frontend"]
    bff["Backend"]
    ctrl["Controller<br/>+ admission webhooks"]
  end

  subgraph TB3["TB3: Kubernetes control plane"]
    api["Kubernetes API server"]
  end

  subgraph TB5a["TB5: Tenant namespace A"]
    wsA["Workspace pod A"]
  end

  subgraph TB5b["TB5: Tenant namespace B"]
    wsB["Workspace pod B"]
  end

  browser -->|"0: HTTPS + session"| gw
  gw <-.->|"OIDC login"| idp
  gw -->|"static UI"| fe
  gw -->|"1-6: REST + identity headers (TB2)"| bff
  bff -->|"a: SubjectAccessReview for the user"| api
  bff -->|"b: if allowed, read / write resources<br/>on the user's behalf (as backend ServiceAccount)"| api
  api -->|"watch / admission review"| ctrl
  ctrl -->|"7: create resources,<br/> run activity probes (exec)"| api
  gw -->|"2: /workspace/connect/ns/name/port (TB2)"| wsA
  wsA -->|"8: Workspace ServiceAccount token (TB3)"| api
  wsA -.-x|"cross-Tenant traffic denied (R5)"| wsB

  classDef boundary stroke-dasharray: 5 5
  class TB1,TB3,TB4,TB5a,TB5b boundary
```

Trust boundaries:

- **TB1**: between the browser/Internet and the ingress gateway.
- **TB2**: between the gateway and everything behind it. Identity headers (`kubeflow-userid`,
  `kubeflow-groups` by default) cross this boundary and are trusted on the inside.
- **TB3**: between the Kubernetes API server and its callers: the Notebooks components and Workspace
  Processes using their Workspace's ServiceAccount token.
- **TB4**: between Tenant namespaces and the Notebooks system namespace.
- **TB5**: between one Tenant namespace and another.

Actions (numbers refer to the diagram):

| #   | Action                                   | Actor                  | Where it is checked                                                                                                         |
| --- | ---------------------------------------- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| 0   | Log in                                   | Any user               | Gateway / auth proxy against the identity provider                                                                          |
| 1   | Create, update, delete a Workspace       | Tenant Member (edit)   | SubjectAccessReview for the user; admission webhook validates against the WorkspaceKind; `spec.kind` is immutable       |
| 2   | Connect to a Workspace                   | Tenant Member          | Gateway authentication and per-Tenant route authorization (Platform Administrator, see R3); controller-generated route only |
| 3   | Pause / resume a Workspace               | Tenant Member (edit)   | Backend SubjectAccessReview                                                                                                     |
| 4   | Manage Secrets and PVCs                  | Tenant Member (edit)   | Backend SubjectAccessReview                                                                                                     |
| 5   | View Workspace pod details, logs, events | Tenant Member (view)   | Backend SubjectAccessReview                                                                                                     |
| 6   | Create, update, delete a WorkspaceKind   | Platform Administrator | Backend SubjectAccessReview (cluster-scoped); admission webhook                                                                 |
| 7   | Reconcile Workspaces and WorkspaceKinds  | Controller             | Controller ServiceAccount RBAC; output derived only from the Workspace's selected WorkspaceKind options                     |
| 8   | Call the Kubernetes API from a Workspace | Workspace Process      | Kubernetes RBAC of the Workspace's own ServiceAccount: only the WorkspaceKind's ClusterRoles, bound in its namespace (R13)  |

Tenant Members never supply a pod spec. They choose options (image, pod configuration),
volumes and Secrets from their own namespace, and pod labels/annotations; everything else
comes from the WorkspaceKind.

## 3. Goals and non-goals

Security goals:

- **G1 Tenant isolation through the backend**: a user can read or modify Workspaces, Secrets, PVCs
  and pod logs only where their own Kubernetes RBAC allows it. The backend never grants more than
  the user's RBAC (no confused deputy).
- **G2 Workspace access**: only users authorized for a Tenant can reach its Workspaces through the
  gateway.
- **G3 Configuration integrity**: only Platform Administrators can change WorkspaceKinds, and the
  admission webhooks reject invalid or disallowed Workspace and WorkspaceKind changes.
- **G4 Privilege containment**: a Tenant cannot use the controller's cluster-wide permissions to
  obtain anything beyond what its WorkspaceKind options allow, and a Workspace's ServiceAccount
  holds only the permissions its WorkspaceKind grants, inside the Workspace's own namespace.
- **G5 Secret confidentiality**: Secret values handled by the backend are only visible to users
  authorized to read them.
- **G6 Availability (best effort)**: one Tenant cannot easily degrade the controller or backend for
  other Tenants.

Future goals:

- Isolation between users of the same Tenant; Tenant Members can reach each other's Workspaces.
- Container escape, kernel or node compromise.
- Restricting what a Workspace Process does with its own data or network access beyond
  the policies the Platform Administrator configures.

Non-goals:

- Protection against Platform Administrators or anyone with cluster-admin permissions.
- Vulnerabilities in Kubernetes, Istio, the auth proxy or the identity provider themselves.

## 4. Assumptions and Platform Administrator Responsibilities

Kubeflow Notebooks is a component, not a complete platform. Its security depends on the environment
below. Items marked **assumed** are taken as given; items marked **responsibility** must be ensured
by the Platform Administrator (in the [Kubeflow Community Distribution][community-distribution]
these are setup automatically setup alongside Kubeflow Notebooks).

| ID  | Type           | Statement                                                                                                                                                                                                                                                                                                                 |
| --- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A1  | assumed        | The Kubernetes API server's authentication, RBAC and admission work correctly, and SubjectAccessReview answers reflect the cluster's RBAC.                                                                                                                                                                                |
| A2  | assumed        | Istio correctly enforces mTLS, `AuthorizationPolicy`s and routing; the identity provider issues tokens only to the right users.                                                                                                                                                                                            |
| A3  | assumed        | Widely used cryptography (TLS, JWT signatures) is sound, and container isolation holds.                                                                                                                                                                                                                                   |
| R1  | responsibility | All traffic to the frontend, backend and Workspaces goes through the gateway over TLS, and every request is authenticated there.                                                                                                                                                                                              |
| R2  | responsibility | **The gateway removes client-supplied identity headers** (the configured `USERID_HEADER` and `GROUPS_HEADER`) on every request and sets them only from the validated identity. The backend trusts these headers unconditionally.                                                                                              |
| R3  | responsibility | Routes under `/workspace/connect/<namespace>/...` are authorized per Tenant at the gateway or sidecar (in Kubeflow, the per-Profile `AuthorizationPolicy`). The controller creates routes, not access rules.                                                                                                              |
| R4  | responsibility | Session cookies are `Secure`, `HttpOnly` and `SameSite=Lax` or stricter, so cross-site requests cannot act with a user's session.                                                                                                                                                                                         |
| R5  | responsibility | NetworkPolicies (ingress **and** egress) restrict Workspace pods to what they need. Tenants cannot reach each other's pods, and Workspace Processes reach the Notebooks system namespace only where required. The shipped Istio overlays restrict backend and frontend ingress to the gateway; keep them.                     |
| R6  | responsibility | Write access to WorkspaceKinds is **equivalent to cluster-admin** (see [section 7][sec-attack-graphs]) and is granted only to Platform Administrators. Review WorkspaceKinds like any privileged cluster change: images, security contexts, ServiceAccount ClusterRoles, request header templates.                        |
| R7  | responsibility | Tenant namespaces use Pod Security Admission (`baseline` or `restricted`) as defence in depth against overly permissive WorkspaceKinds.                                                                                                                                                                                   |
| R8  | responsibility | The validating webhooks keep `failurePolicy: Fail` and the controller stays highly available; Workspace/WorkspaceKind writes are rejected while it is down.                                                                                                                                                               |
| R9  | responsibility | The backend's Swagger UI stays disabled (`SWAGGER_ENABLED=false`, the default) in production.                                                                                                                                                                                                                                 |
| R10 | responsibility | Gateway and backend request logs are retained, so actions can be attributed to users (see Repudiation in [section 6][sec-stride]).                                                                                                                                                                                            |
| R11 | responsibility | Tenant namespaces have `ResourceQuota`s that limit the number and size of Workspaces and PVCs.                                                                                                                                                                                                                            |
| R12 | responsibility | Notebooks component images and WorkspaceKind images come from trusted registries, preferably pinned by digest.                                                                                                                                                                                                            |
| R13 | responsibility | WorkspaceKinds grant Workspace ServiceAccounts only the ClusterRoles their Workspaces need, and no broad roles are bound to the `system:serviceaccounts` groups. Each Workspace's ServiceAccount token is mounted in its pod, so anyone who can reach that Workspace can use the token, even with less RBAC of their own. |

## 5. Actors

Actors with equivalent capabilities are grouped together.

| Actor                               | Trust     | Capabilities                                                                                                                                                                                                                                            |
| ----------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unauthenticated network client      | untrusted | Can send requests to the gateway.                                                                                                                                                                                                                       |
| Authenticated user without access   | untrusted | Has a valid identity but no role in the target Tenant.                                                                                                                                                                                                  |
| Tenant Member (view / edit / admin) | partial   | Manages Workspaces, Secrets and PVCs in their Tenant through the backend or `kubectl`, within their RBAC-assigned permissions.                                                                                                                                                   |
| Workspace Process                   | untrusted | Runs arbitrary code inside the cluster network and can call the Kubernetes API with the Workspace's mounted ServiceAccount token.                                                                                                                       |
| Other in-cluster workloads          | untrusted | Other Kubeflow components and other Tenants' pods; can reach any unrestricted cluster network endpoint.                                                                                                                                                 |
| Platform Administrator              | trusted   | Deploys Notebooks, configures gateway and identity provider, authors WorkspaceKinds.                                                                                                                                                                    |
| Notebooks components                | trusted   | backend ServiceAccount: cluster-wide read/write of Workspaces, WorkspaceKinds, Secrets, PVCs. Controller ServiceAccount: manages per-Workspace resources cluster-wide, binds ClusterRoles in Tenant namespaces, executes activity probes in Workspace pods. |
| External dependencies               | assumed   | Kubernetes API server, Istio gateway and auth proxy, identity provider, container registries.                                                                                                                                                           |

The backend and controller ServiceAccounts are the most privileged identities this project
introduces. Compromising either is roughly equivalent to compromising every Tenant.

## 6. STRIDE summary

| Category                   | Main threat                                                                                                                                                                                                    | Mitigation in Kubeflow Notebooks                                                                                                                                                                              | Responsibilities |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| **S**poofing               | A client forges identity headers, or reuses another user's session, and the backend or a Workspace accepts it.                                                                                                     | The backend authenticates only from the configured headers; shipped `AuthorizationPolicy` and `NetworkPolicy` allow backend/frontend ingress only from the gateway.                                                   | R1, R2, R4       |
| **T**ampering              | A Tenant Member crafts a Workspace to obtain a pod configuration the WorkspaceKind does not offer.                                                                                                             | Tenant Members choose options, not pod specs. Admission webhooks check that the WorkspaceKind exists and offers the selected options. `spec.kind` is immutable.                                               | R6, R8           |
| **R**epudiation            | A user denies having changed a resource.                                                                                                                                                                       | By design, the backend acts with its own ServiceAccount after authorizing the user, so the Kubernetes audit log shows the backend, not the user. Attribution relies on request logs.                                  | R10              |
| **I**nformation disclosure | A user reads another Tenant's Secrets, logs or Workspace traffic.                                                                                                                                              | Every backend API request (except the health check and the optional Swagger UI) runs a SubjectAccessReview for the requesting user with the matching verb, resource and namespace before acting.                  | R3, R5           |
| **D**enial of service      | A Tenant creates many or large Workspaces, or floods the backend or controller.                                                                                                                                    | Kubernetes client rate limits in the backend and controller; resource requests come from WorkspaceKind options.                                                                                                   | R8, R11          |
| **E**levation of privilege | A Tenant uses the controller or backend as a confused deputy, a WorkspaceKind grants more than intended, or a user with access to a Workspace uses its ServiceAccount token to do more than their own RBAC allows. | The controller derives pod security settings and ServiceAccount RoleBindings only from the WorkspaceKind; each Workspace gets its own ServiceAccount; RoleBindings are namespaced, never ClusterRoleBindings. | R6, R7, R13      |

## 7. Attack graphs

Leaves are labelled with the mitigation or responsibility that blocks them. Child nodes are
alternatives (OR) unless marked AND.

### A. Act in a Tenant I am not a member of (breaks G1, G5)

```mermaid
graph TD
  A["Act in another Tenant<br/>through the backend"]
  A --> A1["Make the backend see a<br/>forged identity"]
  A1 --> A1a["Send forged headers through a<br/>gateway that does not strip them<br/>(R2)"]
  A1 --> A1b["Reach the backend directly,<br/>bypassing the gateway<br/>(shipped policies, R5)"]
  A --> A2["Ride a Tenant Member's session<br/>(cross-site request or script injection)<br/>(R4, frontend escaping)"]
  A --> A3["backend authorizes a different verb,<br/>resource or namespace than it acts on<br/>(code review, tests)"]
  A --> A4["Obtain the backend ServiceAccount token<br/>(compromise backend pod)<br/>(R5, R12)"]
```

The related goal of reaching another Tenant's Workspace directly (breaks G2) is not drawn
separately, because every branch is covered by a responsibility:

- Use the gateway route `/workspace/connect/<other-namespace>/...` without authorization (R3).
- From a Workspace Process, connect to another Tenant's pod IP or Service, bypassing the gateway
  (R5).
- Forge identity headers so per-Tenant gateway authorization lets the request through (R2).

### B. Gain cluster-level privilege from a Tenant (breaks G3, G4)

```mermaid
graph TD
  B["Gain cluster-level privilege<br/>starting as a Tenant Member"]
  B --> B1["Get a Workspace pod with a privileged<br/>security context or broad ServiceAccount,<br/>then use it from the Workspace Process"]
  B1 --> B1a["Select an option of an overly<br/>permissive WorkspaceKind<br/>(R6, R7)"]
  B1 --> B1b["Create a Workspace that bypasses<br/>admission validation<br/>(webhooks, R8)"]
  B --> B2["Obtain write access to WorkspaceKinds<br/>(R6)"]
  B --> B3["Attack the controller's webhook or<br/>metrics endpoint from a Workspace Process<br/>(R5)"]
  B --> B4["Compromise the controller: bind ClusterRoles<br/>in any Tenant namespace, exec into pods<br/>(R5, R12)"]
```

Because a WorkspaceKind controls pod security contexts and the ClusterRoles bound to every
Workspace's ServiceAccount, and is offered to every Tenant, write access to WorkspaceKinds (B2)
leads directly to B1a. This is why R6 treats it as cluster-admin.

## 8. Supply chain

Container images for the controller, backend and frontend are built and published to
`ghcr.io/kubeflow/notebooks` by GitHub Actions workflows in this repository; third-party actions are
pinned to commit SHAs and Go, npm and GitHub Actions dependencies are updated by Dependabot. A
compromised dependency, workflow or maintainer account could ship a malicious controller or backend
image, which would hold the privileges described in [section 5][sec-actors]. Platform Administrators
should deploy released versions, pinned by digest (R12).

## 9. Reporting

Please report suspected vulnerabilities privately as described in [SECURITY.md][security-policy]. If
you find that this threat model is wrong or incomplete, please open an issue or pull request.

[openssf-threat-modeling]: https://security-assessments.openssf.org/background/threat-modeling/
[community-distribution]: https://github.com/kubeflow/community-distribution/

[security-policy]: SECURITY.md

[sec-assumptions]: #4-assumptions-and-platform-administrator-responsibilities
[sec-actors]: #5-actors
[sec-stride]: #6-stride-summary
[sec-attack-graphs]: #7-attack-graphs
[sec-reporting]: #9-reporting
