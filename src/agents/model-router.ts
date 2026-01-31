/**
 * Model Router - Intelligent model selection based on task complexity
 * 
 * This module analyzes incoming messages and selects the appropriate model
 * based on the complexity of the task. Simple tasks use smaller/cheaper models,
 * while complex tasks use more powerful models.
 * 
 * @author Jordi Neil Sánchez (via Agi ⚡)
 */

import type { OpenClawConfig } from "../config/config.js";
import type { ModelRef } from "./model-selection.js";
import { parseModelRef, normalizeProviderId } from "./model-selection.js";

export type ComplexityLevel = "simple" | "moderate" | "complex" | "expert";

export type ModelRouterConfig = {
  enabled: boolean;
  routerModel?: string; // Model used to classify complexity (default: haiku)
  models: {
    simple?: string;    // e.g., "anthropic/claude-3-haiku-20240307"
    moderate?: string;  // e.g., "anthropic/claude-sonnet-4-20250514"
    complex?: string;   // e.g., "anthropic/claude-sonnet-4-20250514"
    expert?: string;    // e.g., "anthropic/claude-opus-4-5-20250620"
  };
  rules?: {
    codeKeywords?: string[];
    complexKeywords?: string[];
    simplePatterns?: string[];
  };
};

const DEFAULT_ROUTER_CONFIG: ModelRouterConfig = {
  enabled: false,
  routerModel: "anthropic/claude-3-haiku-20240307",
  models: {
    simple: "anthropic/claude-3-haiku-20240307",
    moderate: "anthropic/claude-sonnet-4-20250514",
    complex: "anthropic/claude-sonnet-4-20250514",
    expert: "anthropic/claude-opus-4-5-20250620",
  },
  rules: {
    codeKeywords: [
      "code", "program", "function", "class", "debug", "fix", "implement",
      "refactor", "algorithm", "typescript", "python", "javascript", "sql",
      "api", "database", "deploy", "docker", "kubernetes", "terraform"
    ],
    complexKeywords: [
      "analyze", "design", "architect", "optimize", "security", "performance",
      "research", "compare", "evaluate", "strategy", "plan", "review",
      "explain in detail", "step by step", "comprehensive"
    ],
    simplePatterns: [
      "^(hi|hello|hey|hola)\\b",
      "^what time",
      "^how are you",
      "^thanks",
      "^ok\\b",
      "^yes\\b",
      "^no\\b",
      "\\?$" // Simple questions often end with just ?
    ]
  }
};

/**
 * Analyze message complexity using rule-based heuristics
 * This is a fast first-pass before potentially using LLM classification
 */
export function analyzeMessageComplexityFast(message: string): {
  level: ComplexityLevel;
  confidence: number;
  reason: string;
} {
  const normalized = message.toLowerCase().trim();
  const wordCount = normalized.split(/\s+/).length;
  const config = DEFAULT_ROUTER_CONFIG;
  
  // Check for simple patterns first
  for (const pattern of config.rules?.simplePatterns ?? []) {
    if (new RegExp(pattern, "i").test(normalized)) {
      return { level: "simple", confidence: 0.9, reason: "matches simple pattern" };
    }
  }
  
  // Very short messages are usually simple
  if (wordCount <= 5 && !normalized.includes("code") && !normalized.includes("explain")) {
    return { level: "simple", confidence: 0.8, reason: "very short message" };
  }
  
  // Check for code-related keywords
  const codeKeywords = config.rules?.codeKeywords ?? [];
  const codeMatches = codeKeywords.filter(kw => normalized.includes(kw));
  
  // Check for complexity keywords
  const complexKeywords = config.rules?.complexKeywords ?? [];
  const complexMatches = complexKeywords.filter(kw => normalized.includes(kw));
  
  // Contains code blocks or technical content
  const hasCodeBlock = message.includes("```") || message.includes("`");
  const hasMultipleSteps = /\b(first|then|next|finally|step\s*\d|1\.|2\.)/i.test(message);
  
  // Calculate complexity score
  let score = 0;
  score += codeMatches.length * 2;
  score += complexMatches.length * 1.5;
  score += hasCodeBlock ? 3 : 0;
  score += hasMultipleSteps ? 2 : 0;
  score += Math.min(wordCount / 20, 3); // Longer messages get more points, capped
  
  // Determine level based on score
  if (score >= 8) {
    return { level: "expert", confidence: 0.85, reason: `high complexity score (${score.toFixed(1)})` };
  } else if (score >= 5) {
    return { level: "complex", confidence: 0.8, reason: `moderate-high complexity (${score.toFixed(1)})` };
  } else if (score >= 2) {
    return { level: "moderate", confidence: 0.75, reason: `some complexity indicators (${score.toFixed(1)})` };
  } else {
    return { level: "simple", confidence: 0.7, reason: `low complexity score (${score.toFixed(1)})` };
  }
}

/**
 * Build the prompt for LLM-based complexity classification
 */
export function buildComplexityClassificationPrompt(message: string): string {
  return `You are a task complexity classifier. Analyze the following user message and classify its complexity level.

Respond with ONLY one of these four words:
- SIMPLE: Greetings, simple questions, basic tasks, short acknowledgments
- MODERATE: Standard questions, simple coding tasks, basic explanations
- COMPLEX: Multi-step tasks, code review, debugging, detailed analysis
- EXPERT: Architecture design, security analysis, complex algorithms, research tasks

User message:
"""
${message}
"""

Classification:`;
}

/**
 * Parse the LLM response to extract complexity level
 */
export function parseComplexityResponse(response: string): ComplexityLevel {
  const normalized = response.trim().toUpperCase();
  if (normalized.includes("SIMPLE")) return "simple";
  if (normalized.includes("MODERATE")) return "moderate";
  if (normalized.includes("COMPLEX")) return "complex";
  if (normalized.includes("EXPERT")) return "expert";
  // Default to moderate if unclear
  return "moderate";
}

/**
 * Get the configured model for a given complexity level
 */
export function getModelForComplexity(
  level: ComplexityLevel,
  config: ModelRouterConfig,
  defaultProvider: string
): ModelRef | null {
  const modelString = config.models[level];
  if (!modelString) return null;
  return parseModelRef(modelString, defaultProvider);
}

/**
 * Resolve the model router configuration from OpenClaw config
 */
export function resolveModelRouterConfig(cfg: OpenClawConfig): ModelRouterConfig {
  const routerCfg = (cfg.agents?.defaults as Record<string, unknown>)?.modelRouter as
    | Partial<ModelRouterConfig>
    | undefined;
  
  if (!routerCfg) {
    return { ...DEFAULT_ROUTER_CONFIG, enabled: false };
  }
  
  return {
    enabled: routerCfg.enabled ?? false,
    routerModel: routerCfg.routerModel ?? DEFAULT_ROUTER_CONFIG.routerModel,
    models: {
      ...DEFAULT_ROUTER_CONFIG.models,
      ...routerCfg.models,
    },
    rules: {
      ...DEFAULT_ROUTER_CONFIG.rules,
      ...routerCfg.rules,
    },
  };
}

/**
 * Main function to route a message to the appropriate model
 * Uses fast heuristic analysis, with optional LLM fallback for uncertain cases
 */
export async function routeMessageToModel(params: {
  message: string;
  cfg: OpenClawConfig;
  defaultProvider: string;
  defaultModel: ModelRef;
  useLlmClassification?: boolean;
  llmClassifier?: (prompt: string) => Promise<string>;
}): Promise<{
  model: ModelRef;
  complexity: ComplexityLevel;
  confidence: number;
  reason: string;
  usedLlm: boolean;
}> {
  const config = resolveModelRouterConfig(params.cfg);
  
  // If router is disabled, return default model
  if (!config.enabled) {
    return {
      model: params.defaultModel,
      complexity: "moderate",
      confidence: 1.0,
      reason: "model router disabled",
      usedLlm: false,
    };
  }
  
  // First, try fast heuristic analysis
  const fastAnalysis = analyzeMessageComplexityFast(params.message);
  
  // If confidence is high enough, use the fast result
  if (fastAnalysis.confidence >= 0.8 || !params.useLlmClassification) {
    const model = getModelForComplexity(fastAnalysis.level, config, params.defaultProvider);
    return {
      model: model ?? params.defaultModel,
      complexity: fastAnalysis.level,
      confidence: fastAnalysis.confidence,
      reason: fastAnalysis.reason,
      usedLlm: false,
    };
  }
  
  // For uncertain cases, optionally use LLM classification
  if (params.llmClassifier) {
    try {
      const prompt = buildComplexityClassificationPrompt(params.message);
      const response = await params.llmClassifier(prompt);
      const level = parseComplexityResponse(response);
      const model = getModelForComplexity(level, config, params.defaultProvider);
      
      return {
        model: model ?? params.defaultModel,
        complexity: level,
        confidence: 0.9, // LLM classification is generally reliable
        reason: "LLM classification",
        usedLlm: true,
      };
    } catch (error) {
      // Fall back to heuristic on error
      console.warn("[model-router] LLM classification failed, using heuristics:", error);
    }
  }
  
  // Fallback to fast analysis
  const model = getModelForComplexity(fastAnalysis.level, config, params.defaultProvider);
  return {
    model: model ?? params.defaultModel,
    complexity: fastAnalysis.level,
    confidence: fastAnalysis.confidence,
    reason: fastAnalysis.reason + " (LLM fallback)",
    usedLlm: false,
  };
}

/**
 * Log model routing decision for debugging/analytics
 */
export function logModelRoutingDecision(params: {
  sessionKey: string;
  message: string;
  decision: {
    model: ModelRef;
    complexity: ComplexityLevel;
    confidence: number;
    reason: string;
    usedLlm: boolean;
  };
}): void {
  const preview = params.message.slice(0, 50) + (params.message.length > 50 ? "..." : "");
  console.log(
    `[model-router] ${params.sessionKey}: "${preview}" → ${params.decision.model.provider}/${params.decision.model.model} ` +
    `(${params.decision.complexity}, confidence: ${params.decision.confidence.toFixed(2)}, ${params.decision.reason})`
  );
}
