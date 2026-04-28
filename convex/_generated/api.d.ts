/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as agent from "../agent.js";
import type * as chat from "../chat.js";
import type * as e2e from "../e2e.js";
import type * as http from "../http.js";
import type * as mockProviders from "../mockProviders.js";
import type * as models from "../models.js";
import type * as playground from "../playground.js";
import type * as provider from "../provider.js";
import type * as providerAuth from "../providerAuth.js";
import type * as providerCredentials from "../providerCredentials.js";
import type * as tooling from "../tooling.js";
import type * as tools from "../tools.js";
import type * as workflowToolRunner from "../workflowToolRunner.js";
import type * as workflows from "../workflows.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  agent: typeof agent;
  chat: typeof chat;
  e2e: typeof e2e;
  http: typeof http;
  mockProviders: typeof mockProviders;
  models: typeof models;
  playground: typeof playground;
  provider: typeof provider;
  providerAuth: typeof providerAuth;
  providerCredentials: typeof providerCredentials;
  tooling: typeof tooling;
  tools: typeof tools;
  workflowToolRunner: typeof workflowToolRunner;
  workflows: typeof workflows;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
