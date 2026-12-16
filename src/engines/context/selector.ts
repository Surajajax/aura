import type {
  AssetAnalysis,
} from "../../contracts/analysis";

const STOP_WORDS = new Set([
  "a",
  "an",
  "the",
  "and",
  "or",
  "in",
  "on",
  "to",
  "of",
  "for",
  "with",
  "it",
  "is",
  "at",
  "from",
  "make",
  "video",
  "clip",
  "show",
  "use",
]);

function tokenize(text: string): Set<string> {
  return new Set(
    (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
      .filter(
        (word) =>
          word.length > 1 &&
          !STOP_WORDS.has(word)
      )
  );
}

type Observation =
  AssetAnalysis["observations"][number];

function scoreObservation(
  observation: Observation,
  keywords: Set<string>
): number {
  const description = tokenize(
    observation.description
  );

  const subjects = tokenize(
    observation.subjects.join(" ")
  );

  const tags = tokenize(
    observation.tags.join(" ")
  );

  const shot = tokenize(
    observation.shotType
  );

  let score = 0;

  for (const keyword of keywords) {
    if (description.has(keyword)) score += 1;
    if (subjects.has(keyword)) score += 3;
    if (tags.has(keyword)) score += 3;
    if (shot.has(keyword)) score += 2;
  }

  return score;
}

export function buildPlannerContext(
  analyses: AssetAnalysis[],
  instruction: string,
  maxObservations = 18
) {
  if (
    analyses.length === 0 ||
    analyses.length > 5
  ) {
    throw new Error(
      "Context requires one to five source assets"
    );
  }

  if (
    !Number.isInteger(maxObservations) ||
    maxObservations < analyses.length ||
    maxObservations > 24
  ) {
    throw new Error("Invalid context budget");
  }

  const query = instruction.trim();

  if (!query || query.length > 1000) {
    throw new Error("Invalid editing instruction");
  }

  const ids = new Set(
    analyses.map((analysis) => analysis.assetId)
  );

  if (ids.size !== analyses.length) {
    throw new Error("Duplicate asset IDs");
  }

  const keywords = tokenize(query);

  const candidates = analyses.flatMap(
    (analysis, assetIndex) =>
      analysis.observations.map(
        (observation) => ({
          assetId: analysis.assetId,
          assetIndex,
          observation,
          score: scoreObservation(
            observation,
            keywords
          ),
        })
      )
  );

  candidates.sort(
    (a, b) =>
      b.score - a.score ||
      a.assetIndex - b.assetIndex ||
      a.observation.timestampUs -
        b.observation.timestampUs
  );

  const selected = new Set<
    (typeof candidates)[number]
  >();

  // Guarantee at least one observation per asset.
  for (const analysis of analyses) {
    const best = candidates.find(
      (candidate) =>
        candidate.assetId === analysis.assetId
    );

    if (!best) {
      throw new Error(
        `Missing visual observations for ${analysis.assetId}`
      );
    }

    selected.add(best);
  }

  // Fill the remaining context budget.
  for (const candidate of candidates) {
    if (selected.size >= maxObservations) break;

    selected.add(candidate);
  }

  // Restore chronological order before planning.
  const ordered = [...selected].sort(
    (a, b) =>
      a.assetIndex - b.assetIndex ||
      a.observation.timestampUs -
        b.observation.timestampUs
  );

  const context = {
    instruction: query,

    evidenceType: "sampled-visual-frames",

    assets: analyses.map((analysis) => ({
      assetId: analysis.assetId,

      durationUs: analysis.durationUs,

      category: analysis.category,

      summary: analysis.summary.slice(0, 240),

      observations: ordered
        .filter(
          (candidate) =>
            candidate.assetId === analysis.assetId
        )
        .map(({ observation }) => ({
          frameIndex: observation.frameIndex,

          timestampUs: observation.timestampUs,

          description:
            observation.description.slice(0, 240),

          shotType: observation.shotType,

          subjects:
            observation.subjects.slice(0, 5),

          tags: observation.tags.slice(0, 6),

          visualQuality: observation.visualQuality,
        })),
    })),
  };

  const encoder = new TextEncoder();

  const originalBytes = encoder.encode(
    JSON.stringify({
      instruction: query,
      analyses,
    })
  ).byteLength;

  const contextBytes = encoder.encode(
    JSON.stringify(context)
  ).byteLength;

  return {
    context,

    metrics: {
      totalObservations: candidates.length,

      selectedObservations: ordered.length,

      originalBytes,

      contextBytes,

      reductionPercent: Number(
        (
          (1 - contextBytes / originalBytes) * 100
        ).toFixed(2)
      ),
    },
  };
}