import { BASELINE_REFUSAL_MESSAGE, withCheckPresentation, withCheckPresentationFromReceipt } from "../recordedCheckPresentation.js";
import { readCheckFeedback } from "#solver-run-admission";
import { submitWithRunAdmission } from "../executionAdmission.js";
import { assertRequiredPresent, ToolInputError } from "../toolDefinition.js";
/**
 * The three live execution tools. Their inputSchemas mirror the backend's
 * current request contract and handlers remain thin HTTP passthroughs.
 */
// Inlined from the product contract §2.3 ExecutionRequest. The doc's
// MCP schema composes `allOf: [ExecutionRequest]` by $ref, but a $ref to a
// markdown file is not resolvable by an MCP client, so ExecutionRequest's
// own required fields (task, policy) are inlined here alongside the
// hard-required idempotency_key. verifier_id is optional: omitting it uses
// the organization's saved check, or the built-in output-presence baseline
// when none is saved. basic_check is read here and never sent.
const taskSchema = {
    type: "object",
    required: ["objective"],
    properties: {
        objective: { type: "string", maxLength: 4000 },
        inputs_ref: {
            type: "object",
            required: ["kind"],
            properties: {
                kind: { enum: ["url_list", "url", "inline_json"] },
                url: { type: "string", format: "uri" },
                json: { type: "object" },
            },
        },
    },
};
const policySchema = {
    type: "object",
    required: ["data_classes", "budget"],
    properties: {
        data_classes: { type: "array", items: { enum: ["public", "sandbox", "tenant_internal"] }, minItems: 1 },
        budget: {
            type: "object",
            required: ["max_cost_usd", "max_runtime_s"],
            properties: {
                max_cost_usd: { type: "number", minimum: 0 },
                max_runtime_s: { type: "integer", minimum: 1 },
            },
        },
        cost_coefficient: { type: "number", minimum: 0, maximum: 1, default: 0.5 },
        on_eval: { type: "array", items: { enum: ["gate", "fallback", "repair_retry"] }, uniqueItems: true },
    },
};
/**
 * `solver_submit` -> `POST /v1/executions`. `idempotency_key` is required IN
 * THIS SCHEMA (not merely in prose): the product contract §1 makes the
 * Idempotency-Key mandatory on POST /v1/executions, and an MCP client that
 * silently generated its own key per call would defeat the safe-replay
 * guarantee (the server documentation's "Idempotency is not optional"). Keeping it
 * in `required` means the schema itself rejects a call that omits it.
 */
export const submitTool = {
    name: "solver_submit",
    description: "Submit a live task using the exact saved model the user approved (POST /v1/executions). " +
        "Before calling, name the task, provider account/connection, exact model, model-usage budget, runtime limit, provider billing, and Millwork platform fee, then obtain explicit paid-run approval. " +
        "Set routing.required_arm_id to the chosen arm_id so another model cannot be selected. The budget is not a hard cap on a provider call already running. " +
        "Use a unique idempotency_key. Omit verifier_id to use the output check saved for the organization; if none is saved, only the built-in output-presence baseline runs, which is not semantic verification. " +
        "If the saved check cannot be used, the tool stops before submission and gives the reason.",
    inputSchema: {
        type: "object",
        required: ["task", "policy", "idempotency_key"],
        allOf: [{ if: { required: ["byok_inventory"] }, else: {
                    properties: { policy: { properties: { budget: { properties: { max_cost_usd: { exclusiveMinimum: 0 } } } } } },
                } }],
        properties: {
            task: taskSchema,
            policy: policySchema,
            verifier_id: { type: "string", minLength: 1,
                description: "An output check for this run. It wins over the saved check." },
            verifier_hash: { type: "string", minLength: 1, maxLength: 200,
                description: "The reviewed definition of verifier_id. The run is refused if the check has changed. Copy it from retry_check_arguments when retrying after host approval." },
            basic_check: { type: "boolean",
                description: "True runs only the built-in output-presence baseline, even when an output check is saved. Ask the person first; cannot be combined with verifier_id." },
            mode: { enum: ["live", "echo"], default: "live" },
            routing: {
                type: "object",
                additionalProperties: false,
                required: ["required_arm_id"],
                properties: {
                    required_arm_id: {
                        type: "string",
                        minLength: 1,
                        description: "The exact saved-model arm_id the user chose. This prevents fallback to another model.",
                    },
                },
            },
            compose: { enum: ["auto"], default: "auto" },
            tested_byok: {
                type: "object", additionalProperties: false,
                required: ["model_deployment_id", "provider_usage_budget_usd", "price_approval_sha256"],
                description: "The exact tested customer-provider quote already reviewed. The tool checks funding and current price before requesting host approval. This API key can spend; this field cannot authorize spending.",
                properties: { model_deployment_id: { type: "string", minLength: 1 },
                    provider_usage_budget_usd: { type: "number", exclusiveMinimum: 0 },
                    price_approval_sha256: { type: "string", pattern: "^[a-f0-9]{64}$" } },
            },
            byok_inventory: {
                type: "object", additionalProperties: false,
                required: ["authority_id", "plan_token", "plan_digest", "original_inputs", "provider_usage_budget_usd", "price_approval_sha256"],
                description: "The original reviewed execute plan and quote for the exact saved route permission. This is not host spending approval; retain it unchanged for recovery.",
                properties: {
                    authority_id: { type: "string", minLength: 1 },
                    plan_token: { type: "string", minLength: 1,
                        description: "The server's bounded signed plan token containing no credential material, custody handle or objective plaintext." },
                    plan_digest: { type: "string", minLength: 1 },
                    original_inputs: { type: "object", additionalProperties: false,
                        required: ["item_id", "route_id", "observation_revision", "purpose", "task", "authority_id"],
                        properties: { item_id: { type: "string", minLength: 1 }, route_id: { type: "string", minLength: 1 },
                            observation_revision: { type: "string", minLength: 1 }, purpose: { const: "execute" },
                            task: { type: "object", additionalProperties: false, required: ["objective"],
                                properties: { objective: { type: "string", maxLength: 4000 } } },
                            authority_id: { type: "string", minLength: 1 },
                            task_envelope: { type: "object", additionalProperties: false,
                                required: ["max_input_tokens", "max_output_tokens", "max_runtime_s", "data_classes"],
                                properties: { max_input_tokens: { type: "integer", minimum: 1 }, max_output_tokens: { type: "integer", minimum: 1 }, max_reasoning_tokens: { type: "integer", minimum: 1 },
                                    max_runtime_s: { type: "integer", minimum: 1 },
                                    data_classes: { type: "array", items: { enum: ["public", "sandbox", "tenant_internal"] } } } },
                        } },
                    provider_usage_budget_usd: { type: "number", minimum: 0 },
                    price_approval_sha256: { type: "string", pattern: "^[a-f0-9]{64}$" },
                },
            },
            idempotency_key: {
                type: "string",
                description: "A unique request key for this submission. Reuse it only for the same request after an uncertain response.",
            },
        },
    },
    async handler(args, context) {
        assertRequiredPresent("solver_submit", submitTool.inputSchema, args);
        const { idempotency_key: idempotencyKey, basic_check: basicCheckArgument, ...body } = args;
        if (typeof idempotencyKey !== "string" || idempotencyKey.trim().length === 0) {
            throw new ToolInputError('solver_submit: "idempotency_key" must be a non-empty caller-owned value.');
        }
        if (body.byok_inventory && (body.tested_byok || body.mode === "echo" || body.verifier_id)) {
            throw new ToolInputError("solver_submit: inventory consent requires the built-in live check and cannot be combined with tested customer-provider consent.");
        }
        const basicCheck = basicCheckArgument === true;
        const omittedVerifier = typeof body.verifier_id !== "string" || body.verifier_id.trim().length === 0;
        if (basicCheck && !omittedVerifier) {
            throw new ToolInputError("solver_submit: pass basic_check or verifier_id, not both. basic_check runs without your own output check.");
        }
        if (body.verifier_hash !== undefined && omittedVerifier) {
            throw new ToolInputError("solver_submit: verifier_hash needs verifier_id. It names the reviewed definition of that check.");
        }
        // Echo is the platform test: it has no output check and reads no saved one.
        if (body.mode === "echo") {
            const outcome = await context.backend.request({ method: "POST", path: "executions", body, idempotencyKey });
            return withCheckPresentation(outcome, { platformTestSelected: omittedVerifier });
        }
        if (omittedVerifier)
            delete body.verifier_id;
        // A member key has no saved check to look for, so nothing can replace the baseline.
        if (context.refuseBaselineSubmit === true && (basicCheck || (omittedVerifier && context.backend.usesMemberKey))) {
            throw new ToolInputError(BASELINE_REFUSAL_MESSAGE);
        }
        const submitted = await submitWithRunAdmission({
            backend: context.backend,
            request: body,
            replayKey: idempotencyKey,
            basicCheck,
            refuseBasicCheck: context.refuseBaselineSubmit === true,
        });
        return withCheckPresentation(submitted.execution, { baselineSelected: submitted.basicCheck });
    },
};
const TERMINAL_STATUSES = new Set(["completed", "failed", "cancelled", "expired"]);
/** `solver_status` -> `GET /v1/executions/{id}`. */
export const statusTool = {
    name: "solver_status",
    description: "Read a run's progress or final outcome (GET /v1/executions/{id}). " +
        "Follow provider_key_recovery.next_action when the run is paused, then check the same execution again. " +
        "Poll queued or running work without a recovery action until it reaches a terminal state. " +
        "check_feedback reports what the run's output check answered. Only availability=available with is_correct=true is a pass; every other value means there is no pass to report.",
    inputSchema: {
        type: "object",
        required: ["execution_id"],
        properties: { execution_id: { type: "string" } },
    },
    async handler(args, context) {
        assertRequiredPresent("solver_status", statusTool.inputSchema, args);
        const outcome = await context.backend.request({
            method: "GET",
            path: `executions/${encodeURIComponent(String(args.execution_id))}`,
        });
        const executionId = String(args.execution_id);
        const pending = { availability: "pending", execution_id: executionId };
        if (outcome.provider_key_recovery)
            return { ...withCheckPresentation(outcome), check_feedback: pending };
        // One receipt read answers both. Its failure is part of the answer.
        const receipt = context.backend.request({
            method: "GET",
            path: `receipts/${encodeURIComponent(executionId)}`,
        });
        const feedback = await readCheckFeedback(executionId, () => receipt);
        const presented = await withCheckPresentationFromReceipt(outcome, () => receipt);
        // A run that is still going has no result to miss yet.
        const finished = TERMINAL_STATUSES.has(outcome.status);
        return { ...presented, check_feedback: feedback.availability === "unavailable" && !finished ? pending : feedback };
    },
};
/** `solver_cancel` -> `POST /v1/executions/{id}/cancel`. */
export const cancelTool = {
    name: "solver_cancel",
    description: "Cancel a running execution (POST /v1/executions/{id}/cancel).",
    inputSchema: {
        type: "object",
        required: ["execution_id"],
        properties: { execution_id: { type: "string" } },
    },
    async handler(args, context) {
        assertRequiredPresent("solver_cancel", cancelTool.inputSchema, args);
        return context.backend.request({
            method: "POST",
            path: `executions/${encodeURIComponent(String(args.execution_id))}/cancel`,
        });
    },
};
/** `solver_result` -> `GET /v1/executions/{id}/result`. */
export const resultTool = {
    name: "solver_result",
    description: "Read the model's answer from a completed live run (GET /v1/executions/{id}/result), " +
        "including requested and resolved model identity when available. Read the matching usage record separately with solver_receipt.",
    inputSchema: {
        type: "object",
        required: ["execution_id"],
        properties: { execution_id: { type: "string" } },
    },
    async handler(args, context) {
        assertRequiredPresent("solver_result", resultTool.inputSchema, args);
        const outcome = await context.backend.request({
            method: "GET",
            path: `executions/${encodeURIComponent(String(args.execution_id))}/result`,
        });
        return withCheckPresentationFromReceipt(outcome, () => context.backend.request({
            method: "GET",
            path: `receipts/${encodeURIComponent(String(args.execution_id))}`,
        }));
    },
};
