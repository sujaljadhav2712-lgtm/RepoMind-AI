import {
  analyzeBugOrStackTrace,
  createConversationAndAsk,
  deleteConversation,
  generateDocumentation,
  generateUnitTestSuggestions,
  getConversationById,
  listCodeReviews,
  listConversations,
  listDebugSessions,
  listGeneratedArtifacts,
  runCodeReview,
  sendConversationMessage,
} from '../services/intelligence.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export function createIntelligenceController(deps = {}) {
  const { aiProvider, vectorSearchExecutor } = deps;

  const listChats = asyncHandler(async (req, res) => {
    const result = await listConversations({
      workspaceId: req.workspace._id,
      repoId: req.params.repoId,
      query: req.query,
    });
    res.status(200).json({
      success: true,
      data: { conversations: result.items, pagination: result.pagination },
    });
  });

  const createChat = asyncHandler(async (req, res) => {
    const result = await createConversationAndAsk(
      {
        workspaceId: req.workspace._id,
        repoId: req.params.repoId,
        userId: req.user.id,
        branch: req.body.branch,
        title: req.body.title,
        message: req.body.message,
      },
      { aiProvider, vectorSearchExecutor }
    );
    res.status(201).json({ success: true, data: result });
  });

  const getChat = asyncHandler(async (req, res) => {
    const conversation = await getConversationById({
      workspaceId: req.workspace._id,
      repoId: req.params.repoId,
      conversationId: req.params.conversationId,
    });
    res.status(200).json({ success: true, data: { conversation } });
  });

  const postChatMessage = asyncHandler(async (req, res) => {
    const result = await sendConversationMessage(
      {
        workspaceId: req.workspace._id,
        repoId: req.params.repoId,
        conversationId: req.params.conversationId,
        message: req.body.message,
      },
      { aiProvider, vectorSearchExecutor }
    );
    res.status(200).json({ success: true, data: result });
  });

  const removeChat = asyncHandler(async (req, res) => {
    await deleteConversation({
      workspaceId: req.workspace._id,
      repoId: req.params.repoId,
      conversationId: req.params.conversationId,
      userId: req.user.id,
      role: req.workspaceMembership.role,
    });
    res.status(200).json({ success: true, data: { message: 'Conversation deleted' } });
  });

  const listReviews = asyncHandler(async (req, res) => {
    const result = await listCodeReviews({
      workspaceId: req.workspace._id,
      repoId: req.params.repoId,
      query: req.query,
    });
    res.status(200).json({
      success: true,
      data: { reviews: result.items, pagination: result.pagination },
    });
  });

  const createReview = asyncHandler(async (req, res) => {
    const review = await runCodeReview(
      {
        workspaceId: req.workspace._id,
        repoId: req.params.repoId,
        userId: req.user.id,
        branch: req.body?.branch,
        targetPath: req.body?.targetPath,
        focus: req.body?.focus,
      },
      { aiProvider, vectorSearchExecutor }
    );
    res.status(201).json({ success: true, data: { review } });
  });

  const listDebug = asyncHandler(async (req, res) => {
    const result = await listDebugSessions({
      workspaceId: req.workspace._id,
      repoId: req.params.repoId,
      query: req.query,
    });
    res.status(200).json({
      success: true,
      data: { sessions: result.items, pagination: result.pagination },
    });
  });

  const createDebug = asyncHandler(async (req, res) => {
    const session = await analyzeBugOrStackTrace(
      {
        workspaceId: req.workspace._id,
        repoId: req.params.repoId,
        userId: req.user.id,
        branch: req.body?.branch,
        errorInput: req.body.errorInput,
      },
      { aiProvider, vectorSearchExecutor }
    );
    res.status(201).json({ success: true, data: { session } });
  });

  const listDocs = asyncHandler(async (req, res) => {
    const result = await listGeneratedArtifacts({
      workspaceId: req.workspace._id,
      repoId: req.params.repoId,
      artifactType: 'documentation',
      query: req.query,
    });
    res.status(200).json({
      success: true,
      data: { docs: result.items, pagination: result.pagination },
    });
  });

  const createDocs = asyncHandler(async (req, res) => {
    const doc = await generateDocumentation(
      {
        workspaceId: req.workspace._id,
        repoId: req.params.repoId,
        userId: req.user.id,
        branch: req.body?.branch,
        subType: req.body?.subType || 'readme',
        targetPath: req.body?.targetPath,
      },
      { aiProvider, vectorSearchExecutor }
    );
    res.status(201).json({ success: true, data: { doc } });
  });

  const listTests = asyncHandler(async (req, res) => {
    const result = await listGeneratedArtifacts({
      workspaceId: req.workspace._id,
      repoId: req.params.repoId,
      artifactType: 'tests',
      query: req.query,
    });
    res.status(200).json({
      success: true,
      data: { testSuggestions: result.items, pagination: result.pagination },
    });
  });

  const createTests = asyncHandler(async (req, res) => {
    const testSuggestion = await generateUnitTestSuggestions(
      {
        workspaceId: req.workspace._id,
        repoId: req.params.repoId,
        userId: req.user.id,
        branch: req.body?.branch,
        targetPath: req.body.targetPath,
        framework: req.body?.framework || 'auto',
      },
      { aiProvider, vectorSearchExecutor }
    );
    res.status(201).json({ success: true, data: { testSuggestion } });
  });

  return {
    listChats,
    createChat,
    getChat,
    postChatMessage,
    removeChat,
    listReviews,
    createReview,
    listDebug,
    createDebug,
    listDocs,
    createDocs,
    listTests,
    createTests,
  };
}
