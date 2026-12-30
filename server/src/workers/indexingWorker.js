import { createAIProvider } from '../ai/aiFactory.js';
import { logger } from '../config/logger.js';
import { CodeChunk } from '../models/CodeChunk.js';
import { INDEXING_JOB_STATUSES, IndexingJob } from '../models/IndexingJob.js';
import { RepoFile } from '../models/RepoFile.js';
import { INDEXING_STATUSES, Repository } from '../models/Repository.js';
import { buildCodeChunks } from '../parsers/codeChunker.js';
import {
  evaluateFileForIndexing,
  MAX_INDEX_FILES_PER_RUN,
} from '../parsers/fileFilter.js';
import { redactSecretsInCode } from '../parsers/secretScanner.js';
import { parseSourceCodeWithAst } from '../parsers/treeSitterParser.js';
import { defaultGitHubService } from '../services/github.service.js';
import {
  getUserGitHubAccessToken,
  markGitHubTokenStatus,
} from '../services/githubAccount.service.js';
import { publishWorkspaceEvent } from '../sockets/eventBus.js';
import { AppError } from '../utils/AppError.js';
import { sha256 } from '../utils/crypto.js';

function isFatalIndexingError(error) {
  if (error?.code === 'GITHUB_TOKEN_INVALID' || error?.code === 'AI_PROVIDER_NOT_CONFIGURED') {
    return true;
  }
  if (
    error?.code === 'AI_EMBEDDING_FAILED' &&
    (error?.statusCode === 503 || error?.statusCode === 429)
  ) {
    return true;
  }
  return false;
}

async function emitProgress(workspaceId, eventName, payload, onEvent) {
  if (typeof onEvent === 'function') {
    await onEvent(eventName, payload);
  }
  await publishWorkspaceEvent(workspaceId, eventName, payload);
}

async function isCancellationRequested(indexingJobId) {
  if (!indexingJobId) return false;
  const doc = await IndexingJob.findById(indexingJobId).select('cancelRequested status').lean();
  return Boolean(doc?.cancelRequested || doc?.status === INDEXING_JOB_STATUSES.CANCELLED);
}

/**
 * BullMQ processor for Phase 3 repository indexing, AST chunking, and embedding generation.
 */
export async function processRepoIndexingJob(
  job,
  {
    githubService = defaultGitHubService,
    aiProvider = null,
    onEvent,
  } = {}
) {
  const { indexingJobId, repositoryId, workspaceId, userId, branch, mode = 'incremental' } = job.data;

  const [repoDoc, jobDoc] = await Promise.all([
    Repository.findOne({ _id: repositoryId, workspaceId }),
    indexingJobId ? IndexingJob.findById(indexingJobId) : null,
  ]);

  if (!repoDoc) {
    logger.warn('Skipping indexing job: repository not found', { repositoryId, workspaceId });
    return { skipped: true };
  }

  const targetBranch = branch || repoDoc.selectedBranch || repoDoc.defaultBranch;
  const provider = aiProvider || createAIProvider();

  if (jobDoc?.cancelRequested || jobDoc?.status === INDEXING_JOB_STATUSES.CANCELLED) {
    await markCancelled(repoDoc, jobDoc, workspaceId, onEvent);
    return { cancelled: true };
  }

  await updateProgress(repoDoc, jobDoc, {
    repoStatus: INDEXING_STATUSES.INDEXING,
    jobStatus: INDEXING_JOB_STATUSES.RUNNING,
    progress: 5,
    stage: 'scanning_tree',
    startedAt: new Date(),
  });
  await emitProgress(
    workspaceId,
    'repo:indexing:progress',
    {
      repositoryId: repoDoc._id.toString(),
      indexingStatus: INDEXING_STATUSES.INDEXING,
      progress: 5,
      stage: 'scanning_tree',
    },
    onEvent
  );

  let tokenOwnerId = userId;
  let token = await getUserGitHubAccessToken(userId, { required: false });
  if (!token && repoDoc.importedBy) {
    tokenOwnerId = repoDoc.importedBy.toString();
    token = await getUserGitHubAccessToken(tokenOwnerId, { required: false });
  }

  try {
    const treeResult = await githubService.getGitTree(token, repoDoc.owner, repoDoc.name, targetBranch);

    const eligibleFiles = [];
    let skippedFiltered = 0;

    for (const entry of treeResult.tree || []) {
      const check = evaluateFileForIndexing(entry);
      if (check.allowed) {
        if (eligibleFiles.length < MAX_INDEX_FILES_PER_RUN) {
          eligibleFiles.push({
            filePath: entry.path.replace(/\\/g, '/'),
            blobSha: entry.sha,
            sizeBytes: entry.size || 0,
            language: check.language,
          });
        } else {
          skippedFiltered += 1;
        }
      } else if (entry.type === 'blob') {
        skippedFiltered += 1;
      }
    }

    const existingFiles = await RepoFile.find({
      repositoryId: repoDoc._id,
      branch: targetBranch,
    }).lean();
    const existingMap = new Map(existingFiles.map((f) => [f.filePath, f]));
    const currentPathSet = new Set(eligibleFiles.map((f) => f.filePath));

    // Remove deleted or newly excluded files and their chunks
    const removedFiles = existingFiles.filter((f) => !currentPathSet.has(f.filePath));
    if (removedFiles.length > 0) {
      const removedIds = removedFiles.map((f) => f._id);
      await Promise.all([
        CodeChunk.deleteMany({ repoFileId: { $in: removedIds } }),
        RepoFile.deleteMany({ _id: { $in: removedIds } }),
      ]);
    }

    let skippedUnchanged = 0;
    const filesToProcess = [];

    for (const fileEntry of eligibleFiles) {
      const prev = existingMap.get(fileEntry.filePath);
      if (mode === 'incremental' && prev && prev.blobSha === fileEntry.blobSha) {
        skippedUnchanged += 1;
      } else {
        filesToProcess.push(fileEntry);
      }
    }

    const totalToProcess = filesToProcess.length;
    let processedFiles = 0;
    let failedFiles = 0;
    let chunksCreated = 0;
    let lastFileErrorMessage = null;

    for (const fileEntry of filesToProcess) {
      if (await isCancellationRequested(indexingJobId)) {
        await markCancelled(repoDoc, jobDoc, workspaceId, onEvent);
        return { cancelled: true };
      }

      try {
        const blob = await githubService.getBlobContent(
          token,
          repoDoc.owner,
          repoDoc.name,
          fileEntry.blobSha,
          fileEntry.filePath
        );

        if (blob.isBinary || blob.content === null) {
          skippedFiltered += 1;
          continue;
        }

        const { sanitizedContent } = redactSecretsInCode(blob.content);
        const astResult = await parseSourceCodeWithAst(sanitizedContent, fileEntry.language);
        const chunks = buildCodeChunks({
          filePath: fileEntry.filePath,
          branch: targetBranch,
          language: fileEntry.language,
          content: sanitizedContent,
          astResult,
        });

        let embeddings = [];
        if (chunks.length > 0) {
          const textsToEmbed = chunks.map(
            (c) => `File: ${c.filePath}\nSymbol: ${c.symbolName || 'module'}\n\n${c.content}`
          );
          embeddings = await provider.generateEmbeddings(textsToEmbed);
        }

        const lineCount = sanitizedContent === '' ? 0 : sanitizedContent.split(/\r?\n/).length;
        const fileHash = sha256(sanitizedContent);

        const repoFileDoc = await RepoFile.findOneAndUpdate(
          {
            repositoryId: repoDoc._id,
            branch: targetBranch,
            filePath: fileEntry.filePath,
          },
          {
            $set: {
              workspaceId: repoDoc.workspaceId,
              blobSha: fileEntry.blobSha,
              language: fileEntry.language,
              sizeBytes: blob.size || fileEntry.sizeBytes,
              lineCount,
              imports: astResult.imports || [],
              exports: astResult.exports || [],
              symbols: astResult.symbols || [],
              contentHash: fileHash,
              lastIndexedAt: new Date(),
            },
          },
          { upsert: true, new: true }
        );

        // Replace chunks cleanly so re-indexing or retries never create duplicates
        await CodeChunk.deleteMany({
          repositoryId: repoDoc._id,
          branch: targetBranch,
          filePath: fileEntry.filePath,
        });

        if (chunks.length > 0) {
          const chunkDocs = chunks.map((chunk, idx) => ({
            ...chunk,
            workspaceId: repoDoc.workspaceId,
            repositoryId: repoDoc._id,
            repoFileId: repoFileDoc._id,
            embedding: embeddings[idx],
          }));
          await CodeChunk.insertMany(chunkDocs, { ordered: true });
          chunksCreated += chunkDocs.length;
        }

        processedFiles += 1;
      } catch (fileErr) {
        if (isFatalIndexingError(fileErr)) {
          throw fileErr;
        }
        failedFiles += 1;
        lastFileErrorMessage = fileErr.message;
        logger.warn('Failed to index file', {
          repositoryId: repoDoc._id.toString(),
          filePath: fileEntry.filePath,
          error: fileErr.message,
        });
      }

      const progress = totalToProcess > 0
        ? Math.min(95, 10 + Math.round(((processedFiles + failedFiles) / totalToProcess) * 85))
        : 95;

      await updateProgress(repoDoc, jobDoc, {
        repoStatus: INDEXING_STATUSES.INDEXING,
        jobStatus: INDEXING_JOB_STATUSES.RUNNING,
        progress,
        stage: 'embedding_chunks',
      });

      await emitProgress(
        workspaceId,
        'repo:indexing:progress',
        {
          repositoryId: repoDoc._id.toString(),
          indexingStatus: INDEXING_STATUSES.INDEXING,
          progress,
          stage: 'embedding_chunks',
        },
        onEvent
      );
    }

    if (totalToProcess > 0 && processedFiles === 0 && failedFiles === totalToProcess) {
      throw new AppError(
        `Indexing failed: all ${failedFiles} file(s) failed to process (${lastFileErrorMessage || 'unknown error'})`,
        502,
        'INDEXING_ALL_FILES_FAILED'
      );
    }

    const [totalIndexedFiles, totalChunks] = await Promise.all([
      RepoFile.countDocuments({ repositoryId: repoDoc._id, branch: targetBranch }),
      CodeChunk.countDocuments({ repositoryId: repoDoc._id, branch: targetBranch }),
    ]);

    const statsSummary = {
      totalFiles: eligibleFiles.length,
      indexedFiles: totalIndexedFiles,
      skippedFiles: skippedFiltered + skippedUnchanged,
      totalChunks,
      failedFiles,
    };

    repoDoc.indexingStatus = INDEXING_STATUSES.COMPLETED;
    repoDoc.indexingProgress = 100;
    repoDoc.indexingStage = 'completed';
    repoDoc.indexingError = null;
    repoDoc.lastIndexedAt = new Date();
    repoDoc.lastIndexedCommitSha = treeResult.sha || repoDoc.lastCommitSha;
    repoDoc.indexingStats = statsSummary;
    await repoDoc.save();

    if (jobDoc) {
      jobDoc.status = INDEXING_JOB_STATUSES.COMPLETED;
      jobDoc.progress = 100;
      jobDoc.stage = 'completed';
      jobDoc.stats = {
        totalFiles: eligibleFiles.length,
        processedFiles,
        skippedUnchanged,
        removedFiles: removedFiles.length,
        failedFiles,
        chunksCreated,
      };
      jobDoc.completedAt = new Date();
      await jobDoc.save();
    }

    await emitProgress(
      workspaceId,
      'repo:indexing:completed',
      {
        repositoryId: repoDoc._id.toString(),
        indexingStatus: INDEXING_STATUSES.COMPLETED,
        progress: 100,
        indexingStats: statsSummary,
      },
      onEvent
    );

    return {
      repositoryId: repoDoc._id.toString(),
      branch: targetBranch,
      mode,
      stats: statsSummary,
    };
  } catch (error) {
    if (error?.code === 'GITHUB_TOKEN_INVALID' && tokenOwnerId) {
      await markGitHubTokenStatus(tokenOwnerId, 'revoked');
    }

    repoDoc.indexingStatus = INDEXING_STATUSES.FAILED;
    repoDoc.indexingStage = 'failed';
    repoDoc.indexingError = error.message;
    await repoDoc.save();

    if (jobDoc) {
      jobDoc.status = INDEXING_JOB_STATUSES.FAILED;
      jobDoc.stage = 'failed';
      jobDoc.errorMessage = error.message;
      jobDoc.completedAt = new Date();
      await jobDoc.save();
    }

    await emitProgress(
      workspaceId,
      'repo:indexing:failed',
      {
        repositoryId: repoDoc._id.toString(),
        indexingStatus: INDEXING_STATUSES.FAILED,
        error: error.message,
      },
      onEvent
    );

    throw error;
  }
}

async function updateProgress(repoDoc, jobDoc, { repoStatus, jobStatus, progress, stage, startedAt }) {
  repoDoc.indexingStatus = repoStatus;
  repoDoc.indexingProgress = progress;
  repoDoc.indexingStage = stage;
  await repoDoc.save();

  if (jobDoc) {
    jobDoc.status = jobStatus;
    jobDoc.progress = progress;
    jobDoc.stage = stage;
    if (startedAt && !jobDoc.startedAt) {
      jobDoc.startedAt = startedAt;
    }
    await jobDoc.save();
  }
}

async function markCancelled(repoDoc, jobDoc, workspaceId, onEvent) {
  repoDoc.indexingStatus = INDEXING_STATUSES.CANCELLED;
  repoDoc.indexingStage = 'cancelled';
  await repoDoc.save();

  if (jobDoc) {
    jobDoc.status = INDEXING_JOB_STATUSES.CANCELLED;
    jobDoc.stage = 'cancelled';
    jobDoc.completedAt = new Date();
    await jobDoc.save();
  }

  await emitProgress(
    workspaceId,
    'repo:indexing:cancelled',
    {
      repositoryId: repoDoc._id.toString(),
      indexingStatus: INDEXING_STATUSES.CANCELLED,
    },
    onEvent
  );
}
