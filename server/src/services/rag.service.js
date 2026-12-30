import mongoose from 'mongoose';
import { createAIProvider } from '../ai/aiFactory.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { CodeChunk } from '../models/CodeChunk.js';

function cosineSimilarity(vecA = [], vecB = []) {
  if (vecA.length === 0 || vecA.length !== vecB.length) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i += 1) {
    dot += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Builds the MongoDB Atlas $vectorSearch aggregation pipeline with strict workspace & repo pre-filters.
 */
export function buildVectorSearchPipeline({
  indexName = env.mongodbVectorIndexName,
  queryVector,
  workspaceId,
  repositoryId,
  branch,
  language,
  limit = 8,
}) {
  const filter = {
    workspaceId: new mongoose.Types.ObjectId(workspaceId),
    repositoryId: new mongoose.Types.ObjectId(repositoryId),
    branch,
  };

  if (language) {
    filter.language = language;
  }

  return [
    {
      $vectorSearch: {
        index: indexName,
        path: 'embedding',
        queryVector,
        numCandidates: Math.max(limit * 10, 60),
        limit,
        filter,
      },
    },
    {
      $project: {
        _id: 1,
        workspaceId: 1,
        repositoryId: 1,
        repoFileId: 1,
        branch: 1,
        filePath: 1,
        language: 1,
        chunkIndex: 1,
        startLine: 1,
        endLine: 1,
        symbolName: 1,
        symbolType: 1,
        imports: 1,
        content: 1,
        score: { $meta: 'vectorSearchScore' },
      },
    },
  ];
}

function applyPathPrefix(results, pathPrefix, limit) {
  return pathPrefix
    ? results.filter((r) => r.filePath?.startsWith(pathPrefix)).slice(0, limit)
    : results.slice(0, limit);
}

/**
 * Runs Atlas $vectorSearch and safely falls back to tenant-scoped cosine similarity
 * when the Atlas Vector Search index is missing, still building, or unavailable.
 */
export async function executeVectorSearchWithFallback({
  pipeline,
  pathPrefix,
  limit,
  runAggregate = (aggPipeline) => CodeChunk.aggregate(aggPipeline),
  runFallback,
  log = logger,
}) {
  try {
    const results = await runAggregate(pipeline);
    if (results.length > 0) {
      return applyPathPrefix(results, pathPrefix, limit);
    }
    log.warn(
      'Atlas Vector Search returned 0 results; falling back to tenant-scoped cosine search. Verify that the Atlas vector_index exists and is READY.',
      { indexName: pipeline?.[0]?.$vectorSearch?.index }
    );
  } catch (error) {
    log.warn(
      'Atlas Vector Search query failed; falling back to tenant-scoped cosine search.',
      { indexName: pipeline?.[0]?.$vectorSearch?.index, error: error.message }
    );
  }

  return runFallback();
}

/**
 * Retrieves semantically relevant code chunks for a repository using Atlas Vector Search
 * (or cosine similarity fallback in test / explicit local fallback mode / when Atlas index is missing).
 */
export async function retrieveRelevantChunks({
  workspaceId,
  repositoryId,
  branch,
  query,
  limit = 8,
  language,
  pathPrefix,
  aiProvider = null,
  vectorSearchExecutor = null,
}) {
  const provider = aiProvider || createAIProvider();
  const [queryVector] = await provider.generateEmbeddings([query]);

  if (typeof vectorSearchExecutor === 'function') {
    const pipeline = buildVectorSearchPipeline({
      queryVector,
      workspaceId,
      repositoryId,
      branch,
      language,
      limit,
    });
    const results = await vectorSearchExecutor(pipeline);
    return applyPathPrefix(results, pathPrefix, limit);
  }

  const runCosineFallback = async () => {
    // Strictly scoped by workspaceId, repositoryId, and branch to preserve tenant isolation.
    const mongoFilter = {
      workspaceId: new mongoose.Types.ObjectId(workspaceId),
      repositoryId: new mongoose.Types.ObjectId(repositoryId),
      branch,
    };
    if (language) {
      mongoFilter.language = language;
    }
    if (pathPrefix) {
      mongoFilter.filePath = { $regex: `^${escapeRegex(pathPrefix)}` };
    }

    const candidates = await CodeChunk.find(mongoFilter)
      .select(
        '_id workspaceId repositoryId repoFileId branch filePath language chunkIndex startLine endLine symbolName symbolType imports content embedding'
      )
      .limit(500)
      .lean();

    const scored = candidates
      .map((doc) => {
        const score = cosineSimilarity(queryVector, doc.embedding);
        const { embedding: _omit, ...rest } = doc;
        return { ...rest, score };
      })
      .sort((a, b) => b.score - a.score);

    return scored.slice(0, limit);
  };

  if (env.vectorSearchMode === 'atlas' && !env.isTest) {
    const fetchLimit = pathPrefix ? Math.min(limit * 3, 30) : limit;
    const pipeline = buildVectorSearchPipeline({
      queryVector,
      workspaceId,
      repositoryId,
      branch,
      language,
      limit: fetchLimit,
    });

    return executeVectorSearchWithFallback({
      pipeline,
      pathPrefix,
      limit,
      runFallback: runCosineFallback,
    });
  }

  return runCosineFallback();
}
