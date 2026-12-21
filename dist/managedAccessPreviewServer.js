#!/usr/bin/env node
import { readFileSync, realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ErrorCode, ListToolsRequestSchema, McpError } from "@modelcontextprotocol/sdk/types.js";
import { ManagedAccessPreview, isManagedMemberKey, managedOutputCheckLabel, requireManagedInput, } from "../dist/sdk/managedAccessPreview.js";
import { closeManagedWithHostRecovery, submitManagedWithHostApproval } from "../dist/sdk/managedHostApproval.js";
import { SolverApiError, SolverApiNetworkError } from "./errors.js";
import { SolverBackendClient } from "./httpClient.js";
import { assertRequiredPresent, ToolInputError } from "./toolDefinition.js";
const text = { type: "string", minLength: 1 };
const fields = {
    model_id: text, objective: text,
    max_runtime_s: { type: "integer", minimum: 1, maximum: 30 },
    max_output_tokens: { type: "integer", minimum: 1, maximum: 128 },
};
function objectSchema(properties, required = Object.keys(properties ?? {})) {
    return { type: "object", properties, required, additionalProperties: false };
}
const quotePlan = objectSchema(fields);
const intent = { quoted: { type: "object" }, input: quotePlan, request_key: text };
const ownedRun = objectSchema({ request_id: text });
export function buildManagedAccessPreviewServer(backendOptions, profile) {
    if (profile.enabled !== true || !isManagedMemberKey(backendOptions.apiKey)) {
        throw new Error("Enable the private managed fixture with a member credential.");
    }
    const access = new ManagedAccessPreview(new SolverBackendClient({ ...backendOptions, maxRetries: backendOptions.maxRetries ?? 0 }));
    const tool = (suffix, description, inputSchema, handler, readOnlyHint, idempotentHint) => ({ name: `solver_managed_${suffix}`, description, inputSchema, annotations: { readOnlyHint, idempotentHint }, handler });
    const tools = [
        tool("models", "List the member’s currently eligible managed models.", objectSchema({}), () => access.models(), true, true),
        tool("quote", "Get an exact quote for bounded sandbox text. Quoting starts no provider call.", quotePlan, async (args) => {
            const input = args;
            requireManagedInput(input);
            return { ...await access.quote(input) };
        }, false, false),
        tool("submit", `Submit the exact managed quote and inputs under the host’s one-run approval. ${managedOutputCheckLabel}.`, objectSchema(intent), async (args) => {
            const { input, quoted, request_key } = args;
            return submitManagedWithHostApproval(access, { input, quoted, requestKey: request_key }, profile.refuseBaselineSubmit);
        }, false, true),
        tool("outcome", "Recover an original managed submission by its original request key. This read cannot submit a run.", objectSchema({ request_key: text }), async (args) => ({ ...await access.outcome(args.request_key) }), true, true),
        tool("close", "Close the original managed request without spending. Pass original inputs if a local host reservation should be released.", objectSchema(intent, ["quoted", "request_key"]), args => {
            const { input, quoted, request_key } = args;
            return closeManagedWithHostRecovery(access, { input, quoted, requestKey: request_key });
        }, false, true),
        tool("status", "Read an owned managed run by its permanent request ID.", ownedRun, async (args) => ({ ...await access.status(args.request_id), output_check: managedOutputCheckLabel }), true, true),
        tool("result", "Read the member’s own retained model answer by permanent request ID.", ownedRun, async (args) => ({ ...await access.result(args.request_id), output_check: managedOutputCheckLabel }), true, true),
        tool("receipt", "Read a content-free managed receipt by permanent request ID.", ownedRun, async (args) => ({ ...await access.receipt(args.request_id), output_check: managedOutputCheckLabel }), true, true),
        tool("cancel", "Request cancellation of the member’s own accepted run. An incurred charge can remain.", ownedRun, async (args) => ({ ...await access.cancel(args.request_id) }), false, false),
    ];
    const registry = new Map(tools.map(entry => [entry.name, entry]));
    const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
    const server = new Server({ name: "@millwork/solver-mcp/private-managed", version }, { capabilities: { tools: {} },
        instructions: "Use the privately configured member credential. Review the exact quote and request key before asking the host to approve one submission. Recover any unknown outcome with the original key. Never substitute a new run for an unresolved submission." });
    server.setRequestHandler(ListToolsRequestSchema, async () => ({
        tools: tools.map(({ name, description, inputSchema, annotations }) => ({ name, description, inputSchema, annotations })),
    }));
    server.setRequestHandler(CallToolRequestSchema, async (request) => {
        const selected = registry.get(request.params.name);
        if (!selected)
            throw new McpError(ErrorCode.MethodNotFound, "Unknown managed fixture tool.");
        const args = request.params.arguments ?? {};
        try {
            assertRequiredPresent(selected.name, selected.inputSchema, args);
            if (Object.keys(args).some(field => !Object.hasOwn(selected.inputSchema.properties ?? {}, field))) {
                throw new ToolInputError("Use only the declared managed request fields. An external verifier is unavailable.");
            }
            const output = await selected.handler(args);
            const isError = output.state === "action_required" || output.state === "outcome_unknown"
                || selected.name === "solver_managed_submit" && output.state === "closed_without_acceptance";
            return { content: [{ type: "text", text: JSON.stringify(output, null, 2) }], structuredContent: output, isError };
        }
        catch (error) {
            if (error instanceof ToolInputError)
                throw new McpError(ErrorCode.InvalidParams, error.message);
            const output = error instanceof SolverApiError ? { error: "solver_api_error", problem: error.problem }
                : error instanceof SolverApiNetworkError ? { error: "network_error" }
                    : { error: "managed_preview_failed", message: error instanceof Error ? error.message : "Managed request failed." };
            return { content: [{ type: "text", text: JSON.stringify(output) }], structuredContent: output, isError: true };
        }
    });
    return server;
}
async function main() {
    if (process.env.SOLVERAPI_MANAGED_FIXTURE_PROFILE !== "1")
        throw new Error("Enable the private managed fixture profile.");
    const apiKey = process.env.SOLVERAPI_MANAGED_MEMBER_KEY;
    const baseUrl = process.env.SOLVERAPI_MANAGED_BASE_URL;
    if (!isManagedMemberKey(apiKey) || !baseUrl)
        throw new Error("Configure the member key and fixture API URL privately.");
    const refuseBaselineSubmit = /^(?:1|true)$/i.test(process.env.SOLVERAPI_REFUSE_BASELINE_SUBMIT ?? "");
    const server = buildManagedAccessPreviewServer({ apiKey, baseUrl }, { enabled: true, refuseBaselineSubmit });
    await server.connect(new StdioServerTransport());
}
const entrypoint = process.argv[1];
if (entrypoint !== undefined && import.meta.url === pathToFileURL(realpathSync(entrypoint)).href) {
    main().catch(error => {
        process.stderr.write(`${error instanceof Error ? error.message : "Managed fixture MCP failed to start."}\n`);
        process.exitCode = 1;
    });
}
