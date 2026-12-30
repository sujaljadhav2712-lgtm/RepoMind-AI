import {
  findWorkspaceRepositoryOrThrow,
  getRepositoryBranches,
  getRepositoryCommits,
  getRepositoryContents,
  importRepository,
  listWorkspaceRepositories,
  removeWorkspaceRepository,
  requestRepositorySync,
  selectRepositoryBranch,
} from '../services/repository.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export function createRepositoryController(deps = {}) {
  const { githubService, enqueueSyncJob } = deps;

  const list = asyncHandler(async (req, res) => {
    const result = await listWorkspaceRepositories(req.workspace._id, req.query);
    res.status(200).json({
      success: true,
      data: {
        repositories: result.items,
        pagination: result.pagination,
      },
    });
  });

  const importRepo = asyncHandler(async (req, res) => {
    const repository = await importRepository(
      {
        workspaceId: req.workspace._id,
        userId: req.user.id,
        owner: req.body.owner,
        repo: req.body.repo,
        branch: req.body.branch,
      },
      { githubService }
    );

    res.status(201).json({
      success: true,
      data: { repository },
    });
  });

  const getOne = asyncHandler(async (req, res) => {
    const repository = await findWorkspaceRepositoryOrThrow(req.workspace._id, req.params.repoId);
    res.status(200).json({
      success: true,
      data: { repository: repository.toObject() },
    });
  });

  const remove = asyncHandler(async (req, res) => {
    await removeWorkspaceRepository(req.workspace._id, req.params.repoId);
    res.status(200).json({
      success: true,
      data: { message: 'Repository removed from workspace' },
    });
  });

  const listBranches = asyncHandler(async (req, res) => {
    const result = await getRepositoryBranches(
      {
        workspaceId: req.workspace._id,
        repoId: req.params.repoId,
        userId: req.user.id,
        query: req.query,
      },
      { githubService }
    );
    res.status(200).json({ success: true, data: result });
  });

  const selectBranch = asyncHandler(async (req, res) => {
    const repository = await selectRepositoryBranch(
      {
        workspaceId: req.workspace._id,
        repoId: req.params.repoId,
        userId: req.user.id,
        branch: req.body.branch,
      },
      { githubService }
    );
    res.status(200).json({ success: true, data: { repository } });
  });

  const getContents = asyncHandler(async (req, res) => {
    const content = await getRepositoryContents(
      {
        workspaceId: req.workspace._id,
        repoId: req.params.repoId,
        userId: req.user.id,
        branch: req.query.branch,
        path: req.query.path || '',
      },
      { githubService }
    );
    res.status(200).json({ success: true, data: content });
  });

  const listCommits = asyncHandler(async (req, res) => {
    const result = await getRepositoryCommits(
      {
        workspaceId: req.workspace._id,
        repoId: req.params.repoId,
        userId: req.user.id,
        branch: req.query.branch,
        query: req.query,
      },
      { githubService }
    );
    res.status(200).json({ success: true, data: result });
  });

  const triggerSync = asyncHandler(async (req, res) => {
    const result = await requestRepositorySync(
      {
        workspaceId: req.workspace._id,
        repoId: req.params.repoId,
        userId: req.user.id,
        branch: req.body?.branch,
      },
      { enqueueSyncJob }
    );
    res.status(202).json({ success: true, data: result });
  });

  return {
    list,
    importRepo,
    getOne,
    remove,
    listBranches,
    selectBranch,
    getContents,
    listCommits,
    triggerSync,
  };
}
