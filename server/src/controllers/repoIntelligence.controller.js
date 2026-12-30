import {
  getDependencyAnalysis,
  queueDependencyAnalysis,
  runDependencyAnalysis,
} from '../services/dependencyAnalysis.service.js';
import {
  getImpactTargets,
  listImpactAnalyses,
  runCodeImpactAnalysis,
} from '../services/impactAnalysis.service.js';
import {
  getRepositoryAnalytics,
  queueRepoAnalyticsRefresh,
} from '../services/repoAnalytics.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export function createRepoIntelligenceController(deps = {}) {
  const { githubService, aiProvider, fetchImpl, enqueueAnalysisJob } = deps;

  const getDependencies = asyncHandler(async (req, res) => {
    const result = await getDependencyAnalysis({
      workspaceId: req.workspace._id,
      repoId: req.params.repoId,
      branch: req.query.branch,
    });
    res.status(200).json({ success: true, data: result });
  });

  const analyzeDependencies = asyncHandler(async (req, res) => {
    const payload = {
      workspaceId: req.workspace._id,
      repoId: req.params.repoId,
      userId: req.user.id,
      branch: req.body?.branch,
      checkRegistry: req.body?.checkRegistry !== false,
      checkVulnerabilities: req.body?.checkVulnerabilities !== false,
    };

    if (req.body?.async === true) {
      const queued = await queueDependencyAnalysis(payload, { enqueueAnalysisJob });
      return res.status(202).json({ success: true, data: queued });
    }

    const analysis = await runDependencyAnalysis(payload, { githubService, fetchImpl });
    return res.status(200).json({ success: true, data: { analysis } });
  });

  const listImpactTargets = asyncHandler(async (req, res) => {
    const result = await getImpactTargets({
      workspaceId: req.workspace._id,
      repoId: req.params.repoId,
      branch: req.query.branch,
    });
    res.status(200).json({ success: true, data: result });
  });

  const listImpacts = asyncHandler(async (req, res) => {
    const result = await listImpactAnalyses({
      workspaceId: req.workspace._id,
      repoId: req.params.repoId,
      query: req.query,
    });
    res.status(200).json({
      success: true,
      data: { analyses: result.items, pagination: result.pagination },
    });
  });

  const analyzeImpact = asyncHandler(async (req, res) => {
    const analysis = await runCodeImpactAnalysis(
      {
        workspaceId: req.workspace._id,
        repoId: req.params.repoId,
        userId: req.user.id,
        branch: req.body?.branch,
        targetType: req.body?.targetType || 'file',
        targetPath: req.body.targetPath,
        targetSymbol: req.body?.targetSymbol || null,
        includeAi: Boolean(req.body?.includeAi),
      },
      { aiProvider }
    );
    res.status(201).json({ success: true, data: { analysis } });
  });

  const getAnalytics = asyncHandler(async (req, res) => {
    const result = await getRepositoryAnalytics(
      {
        workspaceId: req.workspace._id,
        repoId: req.params.repoId,
        userId: req.user.id,
        branch: req.query.branch,
        refresh: req.query.refresh === 'true',
      },
      { githubService }
    );
    res.status(200).json({ success: true, data: result });
  });

  const refreshAnalytics = asyncHandler(async (req, res) => {
    const payload = {
      workspaceId: req.workspace._id,
      repoId: req.params.repoId,
      userId: req.user.id,
      branch: req.body?.branch,
    };

    if (req.body?.async === true) {
      const queued = await queueRepoAnalyticsRefresh(payload, { enqueueAnalysisJob });
      return res.status(202).json({ success: true, data: queued });
    }

    const result = await getRepositoryAnalytics(
      { ...payload, refresh: true },
      { githubService }
    );
    return res.status(200).json({ success: true, data: result });
  });

  return {
    getDependencies,
    analyzeDependencies,
    listImpactTargets,
    listImpacts,
    analyzeImpact,
    getAnalytics,
    refreshAnalytics,
  };
}
