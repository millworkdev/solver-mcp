#!/usr/bin/env node
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { type SolverBackendOptions } from "./httpClient.js";
export declare function buildManagedAccessPreviewServer(backendOptions: SolverBackendOptions, profile: {
    enabled: true;
    refuseBaselineSubmit?: boolean;
}): Server;
