import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AnalysisRequest, AssetAnalysis } from "../src/contracts/analysis";
import type { PlannerRequest } from "../src/contracts/planner";
import { analyzeWithGemini } from "../src/engines/ai/gemini";
import { generateEditPlan } from "../src/engines/ai/planner";

// Exercise real gateway retries without waiting for backoff in engine tests.
vi.mock("node:timers/promises", () => ({ setTimeout: vi.fn().mockResolvedValue(undefined) }));

const analysisRequest: AnalysisRequest = {
  assetId: "asset_01", durationUs: 10_000_000, consent: true,
  frames: [{ timestampUs: 2_000_000, imageBase64: "/9j/AA==" }],
};
const analysis: AssetAnalysis = {
  assetId: "asset_01", durationUs: 10_000_000,
  summary: "A person walking.", category: "people", model: "test-model",
  processingTimeMs: 1, usage: null,
  observations: [{
    frameIndex: 0, timestampUs: 2_000_000, description: "A person walking.",
    subjects: ["person"], setting: "outdoors", shotType: "wide",
    visualQuality: "good", tags: ["walking"],
  }],
};
const modelAnalysis = {
  summary: analysis.summary, category: analysis.category,
  observations: analysis.observations.map((observation) => ({
    frameIndex: observation.frameIndex, description: observation.description,
    subjects: observation.subjects, setting: observation.setting,
    shotType: observation.shotType, visualQuality: observation.visualQuality,
    tags: observation.tags,
  })),
};
const plannerRequest: PlannerRequest = {
  consent: true, instruction: "Show a person walking", analyses: [analysis],
  project: {
    id: "project_01", name: "Test", schemaVersion: 1, revision: 7,
    referenceAssetId: null, styleProfile: null,
    assets: [{
      id: "asset_01", name: "video.mp4", mimeType: "video/mp4", sizeBytes: 1000,
      durationUs: 10_000_000, width: 1920, height: 1080, hasAudio: true,
      fingerprint: null, status: "ready",
    }],
    timeline: { fps: 30, durationUs: 0, clips: [] },
  },
};
const modelPlan = {
  summary: "Show a person walking.",
  clips: [{
    assetId: "asset_01", frameIndex: 0, durationUs: 2_000_000,
    effects: { brightness: 0, contrast: 1, saturation: 1 },
    audioGain: 1, reason: "Shows walking.",
  }],
};

function providerResponse(output: unknown) {
  return Response.json({
    candidates: [{
      finishReason: "STOP",
      content: { parts: [
        { text: "Internal thought must not be parsed", thought: true },
        { text: JSON.stringify(output) },
      ] },
    }],
    usageMetadata: { promptTokenCount: 20, candidatesTokenCount: 10, totalTokenCount: 30 },
  });
}

beforeEach(() => {
  vi.stubEnv("GEMINI_API_KEY", "test-key");
  vi.stubEnv("GEMINI_MODEL", "test-primary");
  vi.stubEnv("GEMINI_FALLBACK_MODEL", "test-fallback");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe.each([
  { name: "analysis", run: () => analyzeWithGemini(analysisRequest), output: modelAnalysis },
  { name: "planner", run: () => generateEditPlan(plannerRequest), output: modelPlan },
])("$name gateway integration", ({ run, output }) => {
  it("uses the optional fallback and reports the model that produced the result", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(providerResponse(output));
    vi.stubGlobal("fetch", fetchMock);

    const result = await run();
    expect(result.model).toBe("test-fallback");
    expect(result.usage).toEqual({ inputTokens: 20, outputTokens: 10, totalTokens: 30 });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[2][0]).toContain("/test-fallback:generateContent");
  });

  it.each(["envelope", "schema", "json", "incomplete"])(
    "does not retry an invalid successful response: %s", async (failure) => {
      let response: Response;
      if (failure === "envelope") response = Response.json({ candidates: "invalid" });
      else if (failure === "schema") response = providerResponse({ unexpected: true });
      else response = Response.json({ candidates: [{
        finishReason: failure === "incomplete" ? "MAX_TOKENS" : "STOP",
        content: { parts: [{ text: "not JSON" }] },
      }] });
      const fetchMock = vi.fn().mockResolvedValue(response);
      vi.stubGlobal("fetch", fetchMock);

      await expect(run()).rejects.toBeInstanceOf(Error);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    }
  );
});

it("preserves frame timestamps and sends images only to analysis", async () => {
  const fetchMock = vi.fn().mockResolvedValue(providerResponse(modelAnalysis));
  vi.stubGlobal("fetch", fetchMock);
  const result = await analyzeWithGemini(analysisRequest);
  expect(result.observations[0].timestampUs).toBe(2_000_000);
  expect(JSON.parse(fetchMock.mock.calls[0][1].body).contents[0].parts)
    .toContainEqual({ inlineData: { mimeType: "image/jpeg", data: "/9j/AA==" } });
});

it("compiles the plan against the current revision without mutating the project", async () => {
  const fetchMock = vi.fn().mockResolvedValue(providerResponse(modelPlan));
  vi.stubGlobal("fetch", fetchMock);
  const result = await generateEditPlan(plannerRequest);
  expect(result.command).toMatchObject({
    baseRevision: 7, source: "ai", operations: [{
      type: "insert", index: 0,
      clip: { assetId: "asset_01", sourceInUs: 1_000_000, sourceOutUs: 3_000_000 },
    }],
  });
  expect(plannerRequest.project.timeline.clips).toEqual([]);
  expect(plannerRequest.project.revision).toBe(7);
  const payload = JSON.parse(fetchMock.mock.calls[0][1].body);
  expect(payload.contents[0].parts).toHaveLength(1);
  expect(payload.contents[0].parts[0]).toEqual({ text: expect.any(String) });
});

it("rejects invented frame references without retrying analysis", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(providerResponse({
    ...modelAnalysis, observations: [{ ...modelAnalysis.observations[0], frameIndex: 1 }],
  })));
  await expect(analyzeWithGemini(analysisRequest)).rejects.toThrow("invalid frame references");
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("rejects invented frame references without retrying the planner", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(providerResponse({
    ...modelPlan, clips: [{ ...modelPlan.clips[0], frameIndex: 1 }],
  })));
  await expect(generateEditPlan(plannerRequest)).rejects.toThrow("invalid frame reference");
  expect(fetch).toHaveBeenCalledTimes(1);
});
