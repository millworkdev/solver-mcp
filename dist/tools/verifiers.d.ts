import { type ToolDefinition } from "../toolDefinition.js";
export declare const listVerifiersTool: ToolDefinition;
export declare const showVerifierTool: ToolDefinition;
export declare const connectVerifierTool: ToolDefinition;
export declare const startVerifierConnectionTool: ToolDefinition;
export declare const inspectVerifierConnectionTool: ToolDefinition;
interface ConnectionView {
    status?: unknown;
    handle?: unknown;
    pending_key?: {
        handle?: unknown;
        captured_generation?: unknown;
    } | null;
    last_test?: {
        outcome?: unknown;
        handle?: unknown;
    } | null;
    generation?: unknown;
    last_operation?: {
        kind?: unknown;
        phase?: unknown;
        generation?: unknown;
        resulting_state?: Record<string, unknown>;
    } | {
        status?: unknown;
    } | null;
    [field: string]: unknown;
}
export type PrivateKeyState = "open" | "closed" | "waiting" | "connected" | "completed" | "failed" | "replaced" | "unknown";
/** What one connection read proves about the key of one private page. Anything
 *  it does not prove is unknown. `rememberedHandle` is the key this operation
 *  is already known to have saved. All clients share this rule and its case table. */
export declare function privateKeyState(view: ConnectionView, now: number, rememberedHandle?: string): PrivateKeyState;
export declare const continueVerifierConnectionTool: ToolDefinition;
export declare const disconnectVerifierConnectionTool: ToolDefinition;
export declare const testVerifierTool: ToolDefinition;
export {};
