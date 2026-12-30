import { inventoryRunConsent, type RunRequestPreview } from "#solver-run-admission";
import type { SolverBackendClient } from "./httpClient.js";
import type { Execution, ExecutionRequest } from "./types.js";
interface AccountProjection {
    tenant_id?: unknown;
    managed_pool_quote_required?: unknown;
    balance?: {
        balance_usd?: unknown;
    } | null;
    billing?: {
        platform_fee_usd_per_execution?: unknown;
        review_composer_fee_usd_per_execution?: unknown;
        payment_unavailable_reason?: unknown;
    } | null;
}
interface ModelCatalog {
    models?: unknown;
}
interface SelectedArm {
    arm_id?: unknown;
    kind?: unknown;
    status?: unknown;
    model_deployment_id?: unknown;
    route_authority_id?: unknown;
    route_authority?: Parameters<typeof inventoryRunConsent>[1];
}
export declare class RunAdmissionActionRequired extends Error {
    readonly document: Record<string, unknown>;
    constructor(document: Record<string, unknown>);
}
export declare function deriveRunAdmissionFacts(input: {
    account: AccountProjection;
    arm: SelectedArm;
    catalog: ModelCatalog;
    request: ExecutionRequest;
}): {
    preview: RunRequestPreview;
    costReview: Record<string, unknown>;
};
export declare function submitWithRunAdmission(input: {
    backend: SolverBackendClient;
    request: ExecutionRequest;
    replayKey: string;
    /** Run only the built-in check, although the organization may have saved one. */
    basicCheck?: boolean;
    /** The host's option to refuse a run that has no check of its own. */
    refuseBasicCheck?: boolean;
}): Promise<{
    execution: Execution;
    basicCheck: boolean;
}>;
export declare function settleRunAdmissionFromReceipt(input: {
    executionId: string;
    receipt: unknown;
}): Promise<void>;
export {};
