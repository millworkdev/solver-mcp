#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { buildProviderMcpServer } from "./providerServer.js";
if (process.argv.includes("--help") || process.argv.includes("-h")) {
    process.stdout.write("Millwork provider MCP: five read-only metadata tools and four single-attempt provider writes.\nUsage: solver-provider-mcp\nConfigure outside chat: MILLWORK_PROVIDER_API_KEY (scoped provider:read; add provider:feed only for intended writes), MILLWORK_PROVIDER_API_URL (including /v1).\nWithdraw, feed-source changes and material changes to approved routes require exact server-held human approval. Host confirmation is never approval; uncertain writes are not retried.\nNo domain proof, key management, webhook, operator, paid-probe, custody or customer execution tools are exposed.\n");
}
else {
    const apiKey = process.env.MILLWORK_PROVIDER_API_KEY;
    const baseUrl = process.env.MILLWORK_PROVIDER_API_URL;
    if (!apiKey || !baseUrl) {
        process.stderr.write("Provider API key and base URL are required.\n");
        process.exitCode = 1;
    }
    else {
        try {
            await buildProviderMcpServer({ apiKey, baseUrl }).connect(new StdioServerTransport());
        }
        catch {
            process.stderr.write("Provider MCP could not start. Check its configured API origin and credentials.\n");
            process.exitCode = 1;
        }
    }
}
