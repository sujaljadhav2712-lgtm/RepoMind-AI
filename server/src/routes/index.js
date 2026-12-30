import { Router } from 'express';
import { CodeChunk } from '../models/CodeChunk.js';
import { CodeReview } from '../models/CodeReview.js';
import { CollaborationComment } from '../models/CollaborationComment.js';
import { Conversation } from '../models/Conversation.js';
import { DebugSession } from '../models/DebugSession.js';
import { DependencyAnalysis } from '../models/DependencyAnalysis.js';
import { GeneratedArtifact } from '../models/GeneratedArtifact.js';
import { ImpactAnalysis } from '../models/ImpactAnalysis.js';
import { IndexingJob } from '../models/IndexingJob.js';
import { Notification } from '../models/Notification.js';
import { PullRequestReview } from '../models/PullRequestReview.js';
import { RepoAnalyticsSnapshot } from '../models/RepoAnalyticsSnapshot.js';
import { RepoFile } from '../models/RepoFile.js';
import { Repository } from '../models/Repository.js';
import { createAuthRouter } from './auth.routes.js';
import { createGitHubRouter } from './github.routes.js';
import { createHealthRouter } from './health.routes.js';
import { createNotificationRouter } from './notification.routes.js';
import { createRepositoryRouter } from './repository.routes.js';
import { createUserRouter } from './user.routes.js';
import { createWorkspaceRouter } from './workspace.routes.js';

export function createApiRouter(deps = {}) {
  const router = Router();

  router.use('/health', createHealthRouter(deps.health));
  router.use('/auth', createAuthRouter(deps.auth));
  router.use('/users', createUserRouter());
  router.use('/notifications', createNotificationRouter());
  router.use('/github', createGitHubRouter(deps.github));

  const workspaceDeps = {
    onWorkspaceDeleteCleanup: async (workspaceId) => {
      await Promise.all([
        CodeChunk.deleteMany({ workspaceId }),
        RepoFile.deleteMany({ workspaceId }),
        IndexingJob.deleteMany({ workspaceId }),
        Conversation.deleteMany({ workspaceId }),
        CodeReview.deleteMany({ workspaceId }),
        DebugSession.deleteMany({ workspaceId }),
        GeneratedArtifact.deleteMany({ workspaceId }),
        DependencyAnalysis.deleteMany({ workspaceId }),
        ImpactAnalysis.deleteMany({ workspaceId }),
        RepoAnalyticsSnapshot.deleteMany({ workspaceId }),
        PullRequestReview.deleteMany({ workspaceId }),
        CollaborationComment.deleteMany({ workspaceId }),
        Notification.deleteMany({ workspaceId }),
        Repository.deleteMany({ workspaceId }),
      ]);
    },
    ...(deps.workspace || {}),
  };

  const workspaceRouter = createWorkspaceRouter(workspaceDeps);
  workspaceRouter.use('/:workspaceId/repositories', createRepositoryRouter(deps.repository));
  router.use('/workspaces', workspaceRouter);

  return router;
}

export default createApiRouter();
