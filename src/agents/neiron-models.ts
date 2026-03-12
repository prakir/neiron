import type { ModelDefinitionConfig } from "../config/types.js";

export const NEIRON_BASE_URL = "https://api.neiron.net/v1";
export const NEIRON_DEFAULT_MODEL_ID = "claude-sonnet-4";
export const NEIRON_DEFAULT_MODEL_REF = `neiron/${NEIRON_DEFAULT_MODEL_ID}`;
export const NEIRON_DEFAULT_COST = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
};

export const NEIRON_MODEL_CATALOG = [
  {
    id: "claude-opus-4",
    name: "Claude Opus 4",
    reasoning: true,
    input: ["text", "image"] as const,
    contextWindow: 200000,
    maxTokens: 32768,
  },
  {
    id: "claude-sonnet-4",
    name: "Claude Sonnet 4",
    reasoning: true,
    input: ["text", "image"] as const,
    contextWindow: 200000,
    maxTokens: 16384,
  },
  {
    id: "claude-haiku-4",
    name: "Claude Haiku 4",
    reasoning: false,
    input: ["text", "image"] as const,
    contextWindow: 200000,
    maxTokens: 8192,
  },
  {
    id: "gpt-4o",
    name: "GPT-4o",
    reasoning: false,
    input: ["text", "image"] as const,
    contextWindow: 128000,
    maxTokens: 16384,
  },
  {
    id: "gpt-4o-mini",
    name: "GPT-4o Mini",
    reasoning: false,
    input: ["text"] as const,
    contextWindow: 128000,
    maxTokens: 16384,
  },
  {
    id: "o3",
    name: "o3",
    reasoning: true,
    input: ["text", "image"] as const,
    contextWindow: 200000,
    maxTokens: 100000,
  },
  {
    id: "o4-mini",
    name: "o4-mini",
    reasoning: true,
    input: ["text", "image"] as const,
    contextWindow: 200000,
    maxTokens: 100000,
  },
] as const;

export type NeironCatalogEntry = (typeof NEIRON_MODEL_CATALOG)[number];

export function buildNeironModelDefinition(entry: NeironCatalogEntry): ModelDefinitionConfig {
  return {
    id: entry.id,
    name: entry.name,
    reasoning: entry.reasoning,
    input: [...entry.input],
    cost: NEIRON_DEFAULT_COST,
    contextWindow: entry.contextWindow,
    maxTokens: entry.maxTokens,
  };
}
