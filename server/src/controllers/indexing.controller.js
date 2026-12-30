import {
  cancelRepositoryIndexing,
  getRepositoryIndexingStatus,
  startRepositoryIndexing,
} from '../services/indexing.service.js';
import { retrieveRelevantChunks } from '../services/rag.service.js';
import { findWorkspaceRepositoryOrThrow } from '../services/repository.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export function createIndexingController(deps = {}) {
  const { enqueueIndexingJob, cancelQueuedJob, aiProvider, vectorSearchExecutor } = deps;

  const startIndexing = asyncHandler(async (req, res) => {
    const result = await startRepositoryIndexing(
      {
        workspaceId: req.workspace._id,
        repoId: req.params.repoId,
        userId: req.user.id,
        branch: req.body?.branch,
        mode: req.body?.mode || 'incremental',
      },
      { enqueueIndexingJob }
    );

    res.status(202).json({ success: true, data: result });
  });

  const cancelIndexing = asyncHandler(async (req, res) => {
    const result = await cancelRepositoryIndexing(
      {
        workspaceId: req.workspace._id,
        repoId: req.params.repoId,
      },
      { cancelQueuedJob }
    );

    res.status(200).json({ success: true, data: result });
  });

  const getStatus = asyncHandler(async (req, res) => {
    const result = await getRepositoryIndexingStatus({
      workspaceId: req.workspace._id,
      repoId: req.params.repoId,
    });

    res.status(200).json({ success: true, data: result });
  });

  const semanticSearch = asyncHandler(async (req, res) => {
    const repoDoc = await findWorkspaceRepositoryOrThrow(req.workspace._id, req.params.repoId);
    const branch = req.body.branch || repoDoc.selectedBranch || repoDoc.defaultBranch;

    const chunks = await retrieveRelevantChunks({
      workspaceId: req.workspace._id,
      repositoryId: repoDoc._id,
      branch,
      query: req.body.query,
      limit: req.body.limit || 8,
      language: req.body.language,
      pathPrefix: req.body.pathPrefix,
      aiProvider,
      vectorSearchExecutor,
    });

    res.status(200).json({
      success: true,
      data: {
        branch,
        results: chunks,
      },
    });
  });

  return {
    startIndexing,
    cancelIndexing,
    getStatus,
    semanticSearch,
  };
}
