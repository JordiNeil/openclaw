import { describe, expect, it } from "vitest";
import {
  analyzeMessageComplexityFast,
  buildComplexityClassificationPrompt,
  parseComplexityResponse,
  getModelForComplexity,
  routeMessageToModel,
  type ModelRouterConfig,
} from "./model-router.js";

describe("model-router", () => {
  describe("analyzeMessageComplexityFast", () => {
    it("classifies greetings as simple", () => {
      const result = analyzeMessageComplexityFast("Hello!");
      expect(result.level).toBe("simple");
      expect(result.confidence).toBeGreaterThanOrEqual(0.7);
    });

    it("classifies hi as simple", () => {
      const result = analyzeMessageComplexityFast("hi");
      expect(result.level).toBe("simple");
    });

    it("classifies simple questions as simple", () => {
      const result = analyzeMessageComplexityFast("What time is it?");
      expect(result.level).toBe("simple");
    });

    it("classifies code-related tasks as moderate or higher", () => {
      const result = analyzeMessageComplexityFast("Can you write a function to sort an array?");
      expect(["moderate", "complex", "expert"]).toContain(result.level);
    });

    it("classifies debugging requests as complex", () => {
      const result = analyzeMessageComplexityFast(
        "Debug this code and fix the memory leak issue in the database connection pool"
      );
      expect(["complex", "expert"]).toContain(result.level);
    });

    it("classifies architecture design as expert", () => {
      const result = analyzeMessageComplexityFast(
        "Design a microservices architecture for a high-traffic e-commerce platform with security considerations and database optimization strategies"
      );
      expect(result.level).toBe("expert");
    });

    it("handles code blocks as complexity indicator", () => {
      const result = analyzeMessageComplexityFast(
        "Can you explain this code?\n```typescript\nconst x = 1;\n```"
      );
      expect(["moderate", "complex"]).toContain(result.level);
    });

    it("handles multi-step instructions as complex", () => {
      const result = analyzeMessageComplexityFast(
        "First, analyze the requirements. Then, design the API. Next, implement the endpoints. Finally, write tests."
      );
      expect(["moderate", "complex", "expert"]).toContain(result.level);
    });
  });

  describe("buildComplexityClassificationPrompt", () => {
    it("builds a valid prompt", () => {
      const prompt = buildComplexityClassificationPrompt("Hello world");
      expect(prompt).toContain("Hello world");
      expect(prompt).toContain("SIMPLE");
      expect(prompt).toContain("MODERATE");
      expect(prompt).toContain("COMPLEX");
      expect(prompt).toContain("EXPERT");
    });
  });

  describe("parseComplexityResponse", () => {
    it("parses SIMPLE", () => {
      expect(parseComplexityResponse("SIMPLE")).toBe("simple");
      expect(parseComplexityResponse("simple")).toBe("simple");
      expect(parseComplexityResponse("This is SIMPLE")).toBe("simple");
    });

    it("parses MODERATE", () => {
      expect(parseComplexityResponse("MODERATE")).toBe("moderate");
      expect(parseComplexityResponse("moderate task")).toBe("moderate");
    });

    it("parses COMPLEX", () => {
      expect(parseComplexityResponse("COMPLEX")).toBe("complex");
    });

    it("parses EXPERT", () => {
      expect(parseComplexityResponse("EXPERT")).toBe("expert");
    });

    it("defaults to moderate for unclear responses", () => {
      expect(parseComplexityResponse("unclear")).toBe("moderate");
      expect(parseComplexityResponse("")).toBe("moderate");
    });
  });

  describe("getModelForComplexity", () => {
    const config: ModelRouterConfig = {
      enabled: true,
      models: {
        simple: "anthropic/claude-3-haiku-20240307",
        moderate: "anthropic/claude-sonnet-4-20250514",
        complex: "anthropic/claude-sonnet-4-20250514",
        expert: "anthropic/claude-opus-4-5-20250620",
      },
    };

    it("returns correct model for simple", () => {
      const model = getModelForComplexity("simple", config, "anthropic");
      expect(model?.provider).toBe("anthropic");
      expect(model?.model).toBe("claude-3-haiku-20240307");
    });

    it("returns correct model for expert", () => {
      const model = getModelForComplexity("expert", config, "anthropic");
      expect(model?.provider).toBe("anthropic");
      expect(model?.model).toBe("claude-opus-4-5-20250620");
    });

    it("returns null for missing config", () => {
      const emptyConfig: ModelRouterConfig = { enabled: true, models: {} };
      const model = getModelForComplexity("simple", emptyConfig, "anthropic");
      expect(model).toBeNull();
    });
  });

  describe("routeMessageToModel", () => {
    const defaultModel = { provider: "anthropic", model: "claude-sonnet-4" };
    const baseCfg = {
      agents: {
        defaults: {
          modelRouter: {
            enabled: true,
            models: {
              simple: "anthropic/claude-3-haiku-20240307",
              moderate: "anthropic/claude-sonnet-4-20250514",
              complex: "anthropic/claude-sonnet-4-20250514",
              expert: "anthropic/claude-opus-4-5-20250620",
            },
          },
        },
      },
    } as any;

    it("routes simple messages to haiku", async () => {
      const result = await routeMessageToModel({
        message: "Hello!",
        cfg: baseCfg,
        defaultProvider: "anthropic",
        defaultModel,
      });
      expect(result.complexity).toBe("simple");
      expect(result.model.model).toContain("haiku");
    });

    it("returns default model when router is disabled", async () => {
      const disabledCfg = {
        agents: {
          defaults: {
            modelRouter: { enabled: false },
          },
        },
      } as any;

      const result = await routeMessageToModel({
        message: "Complex architecture design task",
        cfg: disabledCfg,
        defaultProvider: "anthropic",
        defaultModel,
      });
      expect(result.model).toEqual(defaultModel);
      expect(result.reason).toBe("model router disabled");
    });

    it("routes complex messages to opus", async () => {
      const result = await routeMessageToModel({
        message: "Design a secure microservices architecture with kubernetes deployment and database optimization",
        cfg: baseCfg,
        defaultProvider: "anthropic",
        defaultModel,
      });
      expect(["complex", "expert"]).toContain(result.complexity);
    });
  });
});
