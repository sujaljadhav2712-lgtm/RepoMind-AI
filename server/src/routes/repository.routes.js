import { Router } from 'express';
import { z } from 'zod';
import { createIndexingController } from '../controllers/indexing.controller.js';
import { createIntelligenceController } from '../controllers/intelligence.controller.js';
import { createPullRequestController } from '../controllers/pullRequest.controller.js';
import { createRepoIntelligenceController } from '../controllers/repoIntelligence.controller.js';
import { createRepositoryController } from '../controllers/repository.controller.js';
import { requireAuth } from '../middlewares/auth.js';
import { requireCsrf } from '../middlewares/csrf.js';
import { validate } from '../middlewares/validate.js';
import { requireWorkspaceMember } from '../middlewares/workspaceAuth.js';
import { WORKSPACE_ROLES } from '../models/WorkspaceMember.js';

const ALL_ROLES = [WORKSPACE_ROLES.OWNER, WORKSPACE_ROLES.ADMIN, WORKSPACE_ROLES.DEVELOPER];

const importRepoSchema = z.object({
  owner: z.string().trim().min(1).max(100),
  repo: z.string().trim().min(1).max(100),
  branch: z.string().trim().min(1).max(200).optional(),
});

const selectBranchSchema = z.object({
  branch: z.string().trim().min(1).max(200),
});

const syncRepoSchema = z
  .object({
    branch: z.string().trim().min(1).max(200).optional(),
  })
  .optional();

const startIndexingSchema = z
  .object({
    branch: z.string().trim().min(1).max(200).optional(),
    mode: z.enum(['incremental', 'full']).optional(),
  })
  .optional();

const searchSchema = z.object({
  query: z.string().trim().min(1).max(1000),
  branch: z.string().trim().min(1).max(200).optional(),
  limit: z.coerce.number().int().min(1).max(25).optional(),
  language: z.string().trim().max(40).optional(),
  pathPrefix: z.string().trim().max(300).optional(),
});

const createChatSchema = z.object({
  title: z.string().trim().min(1).max(140).optional(),
  branch: z.string().trim().min(1).max(200).optional(),
  message: z.string().trim().min(1).max(4000),
});

const chatMessageSchema = z.object({
  message: z.string().trim().min(1).max(4000),
});

const reviewSchema = z
  .object({
    branch: z.string().trim().min(1).max(200).optional(),
    targetPath: z.string().trim().max(300).optional(),
    focus: z.enum(['general', 'security', 'performance', 'bugs', 'quality']).optional(),
  })
  .optional();

const debugSchema = z.object({
  errorInput: z.string().trim().min(3).max(10000),
  branch: z.string().trim().min(1).max(200).optional(),
});

const docsSchema = z
  .object({
    subType: z.enum(['readme', 'api', 'architecture', 'module']).optional(),
    targetPath: z.string().trim().max(300).optional(),
    branch: z.string().trim().min(1).max(200).optional(),
  })
  .optional();

const testsSchema = z.object({
  targetPath: z.string().trim().min(1).max(300),
  framework: z.enum(['auto', 'jest', 'vitest', 'mocha', 'pytest']).optional(),
  branch: z.string().trim().min(1).max(200).optional(),
});

const analyzeDependenciesSchema = z
  .object({
    branch: z.string().trim().min(1).max(200).optional(),
    checkRegistry: z.boolean().optional(),
    checkVulnerabilities: z.boolean().optional(),
    async: z.boolean().optional(),
  })
  .optional();

const analyzeImpactSchema = z.object({
  branch: z.string().trim().min(1).max(200).optional(),
  targetType: z.enum(['file', 'symbol']).default('file'),
  targetPath: z.string().trim().min(1).max(400),
  targetSymbol: z.string().trim().min(1).max(200).optional().nullable(),
  includeAi: z.boolean().optional(),
});

const refreshAnalyticsSchema = z
  .object({
    branch: z.string().trim().min(1).max(200).optional(),
    async: z.boolean().optional(),
  })
  .optional();

const triggerPrReviewSchema = z
  .object({
    async: z.boolean().optional(),
  })
  .optional();

const updatePrFindingSchema = z.object({
  resolutionStatus: z.enum(['open', 'resolved', 'dismissed']),
});

const publishFindingSchema = z
  .object({
    body: z.string().trim().max(4000).optional(),
  })
  .optional();

const submitGitHubReviewSchema = z.object({
  event: z.enum(['APPROVE', 'REQUEST_CHANGES', 'COMMENT']),
  body: z.string().trim().max(4000).optional(),
  commitId: z.string().trim().max(100).optional(),
  reviewId: z.string().trim().max(40).optional().nullable(),
});

const createCommentSchema = z.object({
  targetType: z.enum(['repository', 'pr', 'pr_finding']).default('repository'),
  pullNumber: z.coerce.number().int().positive().optional().nullable(),
  prReviewId: z.string().trim().max(40).optional().nullable(),
  findingId: z.string().trim().max(60).optional().nullable(),
  body: z.string().trim().min(1).max(4000),
});

const updateCommentSchema = z
  .object({
    body: z.string().trim().min(1).max(4000).optional(),
    status: z.enum(['open', 'resolved']).optional(),
  })
  .refine((d) => d.body !== undefined || d.status !== undefined, {
    message: 'Provide body or status to update',
  });

export function createRepositoryRouter(deps = {}) {
  const router = Router({ mergeParams: true });
  const controller = createRepositoryController(deps);
  const indexingController = createIndexingController(deps.indexing || deps);
  const intelController = createIntelligenceController(deps.intelligence || deps);
  const repoIntelController = createRepoIntelligenceController(deps.repoIntelligence || deps);
  const prController = createPullRequestController(deps.pullRequests || deps);

  router.use(requireAuth);
  router.use(requireCsrf);

  // Phase 2 repository endpoints
  router.get('/', requireWorkspaceMember(ALL_ROLES), controller.list);
  router.post('/', requireWorkspaceMember(ALL_ROLES), validate({ body: importRepoSchema }), controller.importRepo);

  router.get('/:repoId', requireWorkspaceMember(ALL_ROLES), controller.getOne);
  router.delete(
    '/:repoId',
    requireWorkspaceMember([WORKSPACE_ROLES.OWNER, WORKSPACE_ROLES.ADMIN]),
    controller.remove
  );

  router.get('/:repoId/branches', requireWorkspaceMember(ALL_ROLES), controller.listBranches);
  router.patch(
    '/:repoId/branch',
    requireWorkspaceMember(ALL_ROLES),
    validate({ body: selectBranchSchema }),
    controller.selectBranch
  );

  router.get('/:repoId/contents', requireWorkspaceMember(ALL_ROLES), controller.getContents);
  router.get('/:repoId/commits', requireWorkspaceMember(ALL_ROLES), controller.listCommits);
  router.post(
    '/:repoId/sync',
    requireWorkspaceMember(ALL_ROLES),
    validate({ body: syncRepoSchema }),
    controller.triggerSync
  );

  // Phase 3 indexing & semantic retrieval endpoints
  router.get('/:repoId/index/status', requireWorkspaceMember(ALL_ROLES), indexingController.getStatus);
  router.post(
    '/:repoId/index',
    requireWorkspaceMember(ALL_ROLES),
    validate({ body: startIndexingSchema }),
    indexingController.startIndexing
  );
  router.post(
    '/:repoId/index/cancel',
    requireWorkspaceMember(ALL_ROLES),
    indexingController.cancelIndexing
  );
  router.post(
    '/:repoId/search',
    requireWorkspaceMember(ALL_ROLES),
    validate({ body: searchSchema }),
    indexingController.semanticSearch
  );

  // Phase 4 AI Code Intelligence endpoints
  router.get('/:repoId/conversations', requireWorkspaceMember(ALL_ROLES), intelController.listChats);
  router.post(
    '/:repoId/conversations',
    requireWorkspaceMember(ALL_ROLES),
    validate({ body: createChatSchema }),
    intelController.createChat
  );
  router.get(
    '/:repoId/conversations/:conversationId',
    requireWorkspaceMember(ALL_ROLES),
    intelController.getChat
  );
  router.post(
    '/:repoId/conversations/:conversationId/messages',
    requireWorkspaceMember(ALL_ROLES),
    validate({ body: chatMessageSchema }),
    intelController.postChatMessage
  );
  router.delete(
    '/:repoId/conversations/:conversationId',
    requireWorkspaceMember(ALL_ROLES),
    intelController.removeChat
  );

  router.get('/:repoId/reviews', requireWorkspaceMember(ALL_ROLES), intelController.listReviews);
  router.post(
    '/:repoId/reviews',
    requireWorkspaceMember(ALL_ROLES),
    validate({ body: reviewSchema }),
    intelController.createReview
  );

  router.get('/:repoId/debug-sessions', requireWorkspaceMember(ALL_ROLES), intelController.listDebug);
  router.post(
    '/:repoId/debug-sessions',
    requireWorkspaceMember(ALL_ROLES),
    validate({ body: debugSchema }),
    intelController.createDebug
  );

  router.get('/:repoId/docs', requireWorkspaceMember(ALL_ROLES), intelController.listDocs);
  router.post(
    '/:repoId/docs/generate',
    requireWorkspaceMember(ALL_ROLES),
    validate({ body: docsSchema }),
    intelController.createDocs
  );

  router.get('/:repoId/test-suggestions', requireWorkspaceMember(ALL_ROLES), intelController.listTests);
  router.post(
    '/:repoId/test-suggestions',
    requireWorkspaceMember(ALL_ROLES),
    validate({ body: testsSchema }),
    intelController.createTests
  );

  // Phase 5 Batch 1: Repository Intelligence (Dependencies, Impact Analysis, Analytics)
  router.get(
    '/:repoId/dependencies',
    requireWorkspaceMember(ALL_ROLES),
    repoIntelController.getDependencies
  );
  router.post(
    '/:repoId/dependencies/analyze',
    requireWorkspaceMember(ALL_ROLES),
    validate({ body: analyzeDependenciesSchema }),
    repoIntelController.analyzeDependencies
  );

  router.get(
    '/:repoId/impact/targets',
    requireWorkspaceMember(ALL_ROLES),
    repoIntelController.listImpactTargets
  );
  router.get(
    '/:repoId/impact',
    requireWorkspaceMember(ALL_ROLES),
    repoIntelController.listImpacts
  );
  router.post(
    '/:repoId/impact/analyze',
    requireWorkspaceMember(ALL_ROLES),
    validate({ body: analyzeImpactSchema }),
    repoIntelController.analyzeImpact
  );

  router.get(
    '/:repoId/analytics',
    requireWorkspaceMember(ALL_ROLES),
    repoIntelController.getAnalytics
  );
  router.post(
    '/:repoId/analytics/refresh',
    requireWorkspaceMember(ALL_ROLES),
    validate({ body: refreshAnalyticsSchema }),
    repoIntelController.refreshAnalytics
  );

  // Phase 5 Batch 2: GitHub Pull Requests, Automated AI PR Reviews & Collaboration
  router.get('/:repoId/pulls', requireWorkspaceMember(ALL_ROLES), prController.listPulls);
  router.get('/:repoId/pulls/:pullNumber', requireWorkspaceMember(ALL_ROLES), prController.getPull);
  router.get(
    '/:repoId/pulls/:pullNumber/reviews/ai',
    requireWorkspaceMember(ALL_ROLES),
    prController.listAiReviews
  );
  router.post(
    '/:repoId/pulls/:pullNumber/reviews/ai',
    requireWorkspaceMember(ALL_ROLES),
    validate({ body: triggerPrReviewSchema }),
    prController.triggerAiReview
  );
  router.patch(
    '/:repoId/pulls/:pullNumber/reviews/ai/:reviewId/findings/:findingId',
    requireWorkspaceMember(ALL_ROLES),
    validate({ body: updatePrFindingSchema }),
    prController.updateFinding
  );
  router.post(
    '/:repoId/pulls/:pullNumber/reviews/ai/:reviewId/findings/:findingId/publish',
    requireWorkspaceMember(ALL_ROLES),
    validate({ body: publishFindingSchema }),
    prController.publishFinding
  );
  router.post(
    '/:repoId/pulls/:pullNumber/reviews/github',
    requireWorkspaceMember(ALL_ROLES),
    validate({ body: submitGitHubReviewSchema }),
    prController.submitGitHubReview
  );

  router.get('/:repoId/comments', requireWorkspaceMember(ALL_ROLES), prController.listComments);
  router.post(
    '/:repoId/comments',
    requireWorkspaceMember(ALL_ROLES),
    validate({ body: createCommentSchema }),
    prController.createComment
  );
  router.patch(
    '/:repoId/comments/:commentId',
    requireWorkspaceMember(ALL_ROLES),
    validate({ body: updateCommentSchema }),
    prController.editComment
  );
  router.delete(
    '/:repoId/comments/:commentId',
    requireWorkspaceMember(ALL_ROLES),
    prController.removeComment
  );

  return router;
}

export default createRepositoryRouter();
