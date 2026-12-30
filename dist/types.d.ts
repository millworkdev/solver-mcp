import type { inventoryRunConsent } from "#solver-run-admission";
/**
 * Wire types for the objects this MCP server touches. These mirror the TypeScript
 * SDK's wire types exactly (same snake_case wire casing,
 * same enum values) rather than importing that package: the client's build output
 * (`dist/`) is gitignored, so a `file:` dependency on `@millwork/solver` would
 * not resolve for an isolated `npm install && npm run build` of this package
 * before a monorepo/workspace layout lands (a future layout change). Keeping a
 * small, self-contained copy is the minimal-deps choice; the enum values are
 * the load-bearing part and are kept identical to the client so both surfaces reject
 * exactly what the live backend rejects.
 */
export type ArmKind = "model" | "agent" | "skill";
export type ArmStatus = "ready" | "degraded" | "disabled";
export type ModelLifecycle = "preview" | "active" | "deprecated" | "retired";
/** Present on a deployment-bound model arm only when its route is not plainly available. */
export interface RouteAvailability {
    status: "suspended" | "expired" | "retired" | "quarantined" | "deprecated";
    reason: "operator_suspended" | "absent_from_feed" | "not_ready" | "claim_expired" | "t2_expired" | "domain_expired" | "drift" | "provider_admission_ended" | "provider_deprecated";
    since: string;
    /** The provider-declared deprecation date; null for every other status. */
    until: string | null;
}
export type CostClass = "economy" | "standard" | "premium";
export type DataClass = "public" | "sandbox" | "tenant_internal";
export interface ExecutionRequest {
    task: {
        objective: string;
        inputs_ref?: {
            kind: "url_list" | "url" | "inline_json";
            url?: string;
            json?: Record<string, unknown>;
        };
    };
    policy: {
        data_classes: DataClass[];
        budget: {
            max_cost_usd: number;
            max_runtime_s: number;
        };
        cost_coefficient?: number;
        on_eval?: Array<"gate" | "fallback" | "repair_retry">;
    };
    verifier_id?: string;
    /** The reviewed definition of that check. Valid only with verifier_id. */
    verifier_hash?: string;
    mode?: "live" | "echo";
    routing?: {
        required_arm_id: string;
    };
    compose?: "auto";
    byok_inventory?: ReturnType<typeof inventoryRunConsent>;
    tested_byok?: {
        model_deployment_id: string;
        provider_usage_budget_usd: number;
        price_approval_sha256: string;
        approval_token?: string;
    };
    review_composer?: {
        version: "v1";
        repository: string;
        base_ref: string;
        base_sha: string;
        agent_arm_id: string;
        sources: Array<{
            id: "coderabbit";
        } | {
            id: "github";
            checks: Array<{
                workflow_id: number;
                job_name: string;
            }>;
            minimum_approvals: number;
        }>;
        combine: "all" | "any";
        veto_sources: Array<"coderabbit" | "github">;
    };
}
export interface ArmEndpoint {
    url: string;
    auth_ref: string;
}
export interface ArmLifecycle {
    long_running?: boolean;
    cancellable?: boolean;
    max_runtime_s?: number;
}
export interface ArmArtifact {
    content: string;
    version: string;
    editable_regions: string[];
}
/** Full arm record as returned by GET /v1/arms/{armId} and GET /v1/arms. */
export interface Arm {
    arm_id: string;
    kind: ArmKind;
    display_name: string;
    status: ArmStatus;
    model_lifecycle?: ModelLifecycle;
    route_availability?: RouteAvailability;
    capability_tags: string[];
    data_class_grants: DataClass[];
    cost_class?: CostClass;
    provider?: string;
    model_id?: string;
    model_deployment_id?: string;
    route_authority_id?: string;
    route_authority?: Parameters<typeof inventoryRunConsent>[1];
    endpoint?: ArmEndpoint;
    lifecycle?: ArmLifecycle;
    artifact_hash?: string;
    [extra: string]: unknown;
}
/** Body for POST /v1/arms -- one namespace per kind's required fields. */
export interface ArmWrite {
    kind: ArmKind;
    display_name: string;
    capability_tags: string[];
    data_class_grants: DataClass[];
    cost_class?: CostClass;
    provider?: string;
    model_id?: string;
    credential_ref?: string;
    model_deployment_id?: string;
    route_authority_id?: string;
    endpoint?: ArmEndpoint;
    lifecycle?: ArmLifecycle;
    artifact?: ArmArtifact;
}
export interface ArmListFilter {
    kind?: ArmKind;
    status?: ArmStatus;
    cursor?: string;
    limit?: number;
}
/**
 * the product contract's live lifecycle states (Sec4).
 */
export type LifecycleState = "accepted" | "queued" | "running" | "progress" | "completed" | "failed" | "cancelled" | "expired";
export interface Execution {
    execution_id: string;
    status: LifecycleState;
    provider_key_recovery?: {
        state: "waiting_for_provider_key" | "waiting_for_price_approval";
        next_action: "replace_provider_key" | "approve_provider_price";
        connection_id: string;
        expires_at: string;
    };
    decision_packet?: {
        version: "v1";
        verdict: "pass" | "block" | "no_verdict";
        artifact: Record<string, unknown>;
        sources: Array<{
            id: "coderabbit" | "github";
            status: "pass" | "block" | "no_verdict";
            [extra: string]: unknown;
        }>;
        decided_at: string;
        [extra: string]: unknown;
    } | null;
    [extra: string]: unknown;
}
