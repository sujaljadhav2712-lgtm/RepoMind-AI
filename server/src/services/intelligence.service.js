import mongoose from 'mongoose';
import { createAIProvider } from '../ai/aiFactory.js';
import {
  buildHardenedSystemPrompt,
  formatUntrustedCodeContext,
  verifyCitations,
} from '../ai/promptGuard.js';
import { CodeChunk } from '../models/CodeChunk.js';
import { CodeReview } from '../models/CodeReview.js';
import { Conversation } from '../models/Conversation.js';
import { DebugSession } from '../models/DebugSession.js';
import { GeneratedArtifact } from '../models/GeneratedArtifact.js';
import { RepoFile } from '../models/RepoFile.js';
import { parseStackTraceFrames } from '../parsers/stackTraceParser.js';
import { AppError } from '../utils/AppError.js';
import { buildPaginationMeta, parsePagination } from '../utils/pagination.js';
import { retrieveRelevantChunks } from './rag.service.js';
import { findWorkspaceRepositoryOrThrow } from './repository.service.js';

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function getIndexedFilesSummary(repositoryId, branch, limit = 100) {
  return RepoFile.find({ repositoryId, branch })
    .select('filePath language lineCount symbols imports exports')
    .sort({ filePath: 1 })
    .limit(limit)
    .lean();
}

function buildFilesOutlineText(files = []) {
  if (files.length === 0) return 'No indexed files.';
  return files
    .map((f) => {
      const syms = (f.symbols || []).slice(0, 8).map((s) => `${s.name}(${s.startLine}-${s.endLine})`).join(', ');
      return `- ${f.filePath} [${f.language}, ${f.lineCount} lines]${syms ? ` symbols: ${syms}` : ''}`;
    })
    .join('\n');
}

function normalizeSeverity(raw) {
  const allowed = new Set(['critical', 'high', 'medium', 'low', 'info']);
  const val = String(raw || '').toLowerCase();
  return allowed.has(val) ? val : 'medium';
}

function normalizeCategory(raw) {
  const allowed = new Set(['quality', 'bug', 'security', 'performance', 'maintainability']);
  const val = String(raw || '').toLowerCase();
  return allowed.has(val) ? val : 'quality';
}

export async function createConversationAndAsk(
  { workspaceId, repoId, userId, branch, title, message },
  { aiProvider = null, vectorSearchExecutor = null } = {}
) {
  const repoDoc = await findWorkspaceRepositoryOrThrow(workspaceId, repoId);
  const targetBranch = branch?.trim() || repoDoc.selectedBranch || repoDoc.defaultBranch;
  const provider = aiProvider || createAIProvider();

  const [chunks, indexedFiles] = await Promise.all([
    retrieveRelevantChunks({
      workspaceId,
      repositoryId: repoDoc._id,
      branch: targetBranch,
      query: message,
      limit: 8,
      aiProvider: provider,
      vectorSearchExecutor,
    }),
    getIndexedFilesSummary(repoDoc._id, targetBranch, 120),
  ]);

  const reply = await runRagChatTurn({
    repoDoc,
    branch: targetBranch,
    question: message,
    history: [],
    chunks,
    indexedFiles,
    aiProvider: provider,
  });

  const conversation = await Conversation.create({
    workspaceId: repoDoc.workspaceId,
    repositoryId: repoDoc._id,
    userId,
    branch: targetBranch,
    title: (title || message).trim().slice(0, 100),
    messages: [
      { role: 'user', content: message },
      reply,
    ],
  });

  return {
    conversation: conversation.toObject(),
    latestReply: reply,
  };
}

export async function sendConversationMessage(
  { workspaceId, repoId, conversationId, message },
  { aiProvider = null, vectorSearchExecutor = null } = {}
) {
  if (!mongoose.isValidObjectId(conversationId)) {
    throw new AppError('Invalid conversation ID', 400, 'INVALID_IDENTIFIER');
  }

  const [repoDoc, conversation] = await Promise.all([
    findWorkspaceRepositoryOrThrow(workspaceId, repoId),
    Conversation.findOne({ _id: conversationId, workspaceId, repositoryId: repoId }),
  ]);

  if (!conversation) {
    throw new AppError('Conversation not found', 404, 'CONVERSATION_NOT_FOUND');
  }

  const provider = aiProvider || createAIProvider();
  const [chunks, indexedFiles] = await Promise.all([
    retrieveRelevantChunks({
      workspaceId,
      repositoryId: repoDoc._id,
      branch: conversation.branch,
      query: message,
      limit: 8,
      aiProvider: provider,
      vectorSearchExecutor,
    }),
    getIndexedFilesSummary(repoDoc._id, conversation.branch, 120),
  ]);

  const recentHistory = conversation.messages.slice(-6).map((m) => ({
    role: m.role,
    content: m.content,
  }));

  const reply = await runRagChatTurn({
    repoDoc,
    branch: conversation.branch,
    question: message,
    history: recentHistory,
    chunks,
    indexedFiles,
    aiProvider: provider,
  });

  conversation.messages.push({ role: 'user', content: message }, reply);
  await conversation.save();

  return {
    conversation: conversation.toObject(),
    latestReply: reply,
  };
}

async function runRagChatTurn({
  repoDoc,
  branch,
  question,
  history,
  chunks,
  indexedFiles,
  aiProvider,
}) {
  if (chunks.length === 0) {
    return {
      role: 'assistant',
      content:
        'No indexed source code chunks were found for this repository branch. Run repository indexing first so answers can be grounded in real source files.',
      retrievedEvidence: [],
      assumptions: ['Repository has not been indexed yet on this branch, or no relevant files matched.'],
      citations: [],
      retrievedChunkIds: [],
    };
  }

  const systemPrompt = buildHardenedSystemPrompt(
    `You are RepoMind, an AI codebase assistant answering developer questions about repository "${repoDoc.fullName}" (branch "${branch}").
Return JSON with shape:
{
  "answer": "clear technical answer referencing retrieved code",
  "retrievedEvidence": ["exact observations from the provided code"],
  "assumptions": ["explicitly list anything inferred or unverified"],
  "citations": [{ "filePath": "...", "startLine": 1, "endLine": 10, "symbolName": "..." }]
}`
  );

  const contextBlock = formatUntrustedCodeContext(chunks);
  const completion = await aiProvider.generateChatCompletion({
    systemPrompt,
    jsonMode: true,
    messages: [
      ...history,
      {
        role: 'user',
        content: `Indexed Repository Context:\n${contextBlock}\n\nDeveloper Question:\n${question}`,
      },
    ],
  });

  const parsed = completion.parsedJson || {};
  const verifiedCitations = verifyCitations(parsed.citations || [], chunks, indexedFiles);

  return {
    role: 'assistant',
    content: parsed.answer || completion.content || 'Unable to generate an answer.',
    retrievedEvidence: Array.isArray(parsed.retrievedEvidence) ? parsed.retrievedEvidence.map(String) : [],
    assumptions: Array.isArray(parsed.assumptions) ? parsed.assumptions.map(String) : [],
    citations: verifiedCitations,
    retrievedChunkIds: chunks.map((c) => c._id).filter(Boolean),
  };
}

export async function listConversations({ workspaceId, repoId, query = {} }) {
  await findWorkspaceRepositoryOrThrow(workspaceId, repoId);
  const { page, limit, skip } = parsePagination(query);

  const filter = { workspaceId, repositoryId: repoId };
  const [items, total] = await Promise.all([
    Conversation.find(filter)
      .select('title branch userId createdAt updatedAt messages')
      .sort({ updatedAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Conversation.countDocuments(filter),
  ]);

  return {
    items: items.map((c) => ({
      _id: c._id,
      title: c.title,
      branch: c.branch,
      messageCount: c.messages?.length || 0,
      updatedAt: c.updatedAt,
      createdAt: c.createdAt,
    })),
    pagination: buildPaginationMeta({ page, limit, total }),
  };
}

export async function getConversationById({ workspaceId, repoId, conversationId }) {
  if (!mongoose.isValidObjectId(conversationId)) {
    throw new AppError('Invalid conversation ID', 400, 'INVALID_IDENTIFIER');
  }
  await findWorkspaceRepositoryOrThrow(workspaceId, repoId);
  const conv = await Conversation.findOne({
    _id: conversationId,
    workspaceId,
    repositoryId: repoId,
  }).lean();
  if (!conv) {
    throw new AppError('Conversation not found', 404, 'CONVERSATION_NOT_FOUND');
  }
  return conv;
}

export async function deleteConversation({ workspaceId, repoId, conversationId, userId, role }) {
  if (!mongoose.isValidObjectId(conversationId)) {
    throw new AppError('Invalid conversation ID', 400, 'INVALID_IDENTIFIER');
  }
  const conv = await Conversation.findOne({
    _id: conversationId,
    workspaceId,
    repositoryId: repoId,
  });
  if (!conv) {
    throw new AppError('Conversation not found', 404, 'CONVERSATION_NOT_FOUND');
  }
  if (conv.userId.toString() !== userId && role !== 'owner' && role !== 'admin') {
    throw new AppError('Only the author, admin, or owner can delete this conversation', 403, 'FORBIDDEN');
  }
  await Conversation.deleteOne({ _id: conv._id });
}

export async function runCodeReview(
  { workspaceId, repoId, userId, branch, targetPath = '', focus = 'general' },
  { aiProvider = null, vectorSearchExecutor = null } = {}
) {
  const repoDoc = await findWorkspaceRepositoryOrThrow(workspaceId, repoId);
  const targetBranch = branch?.trim() || repoDoc.selectedBranch || repoDoc.defaultBranch;
  const provider = aiProvider || createAIProvider();

  const [chunks, indexedFiles] = await Promise.all([
    retrieveRelevantChunks({
      workspaceId,
      repositoryId: repoDoc._id,
      branch: targetBranch,
      query: `Code review focus ${focus} ${targetPath}`.trim(),
      pathPrefix: targetPath.trim() || undefined,
      limit: 10,
      aiProvider: provider,
      vectorSearchExecutor,
    }),
    getIndexedFilesSummary(repoDoc._id, targetBranch, 120),
  ]);

  if (chunks.length === 0) {
    throw new AppError(
      'No indexed code chunks found for this review scope. Index the repository first.',
      400,
      'REPOSITORY_NOT_INDEXED'
    );
  }

  const systemPrompt = buildHardenedSystemPrompt(
    `You are RepoMind's automated AI code review assistant reviewing "${repoDoc.fullName}" (branch "${targetBranch}").
Provide actionable findings ONLY for code present in the retrieved chunks. Never report unverified assumptions as confirmed vulnerabilities.
Return JSON with shape:
{
  "summary": "overall review summary",
  "findings": [
    {
      "title": "...",
      "severity": "critical|high|medium|low|info",
      "category": "quality|bug|security|performance|maintainability",
      "filePath": "...",
      "startLine": 1,
      "endLine": 10,
      "description": "...",
      "recommendation": "...",
      "suggestedFix": "optional concise snippet"
    }
  ],
  "assumptions": ["list what could not be verified statically"]
}`
  );

  const completion = await aiProviderCall(provider, {
    systemPrompt,
    jsonMode: true,
    messages: [
      {
        role: 'user',
        content: `Review Focus: ${focus}\nTarget Path: ${targetPath || 'repository'}\n\n${formatUntrustedCodeContext(chunks)}`,
      },
    ],
  });

  const parsed = completion.parsedJson || {};
  const rawFindings = Array.isArray(parsed.findings) ? parsed.findings : [];

  const normalizedFindings = rawFindings
    .filter((f) => f && typeof f.filePath === 'string' && f.title)
    .map((f) => {
      const startLine = Math.max(1, Number.parseInt(f.startLine, 10) || 1);
      const endLine = Math.max(startLine, Number.parseInt(f.endLine, 10) || startLine);
      const [checked] = verifyCitations(
        [{ filePath: f.filePath, startLine, endLine }],
        chunks,
        indexedFiles
      );
      return {
        title: String(f.title),
        severity: normalizeSeverity(f.severity),
        category: normalizeCategory(f.category),
        filePath: checked ? checked.filePath : String(f.filePath),
        startLine,
        endLine,
        description: String(f.description || ''),
        recommendation: String(f.recommendation || ''),
        suggestedFix: String(f.suggestedFix || ''),
        citationVerified: Boolean(checked?.verified),
        verificationStatus: 'unverified_ai_finding',
      };
    });

  const review = await CodeReview.create({
    workspaceId: repoDoc.workspaceId,
    repositoryId: repoDoc._id,
    createdBy: userId,
    branch: targetBranch,
    targetPath: targetPath.trim(),
    focus,
    summary: parsed.summary || completion.content || 'Code review completed.',
    assumptions: Array.isArray(parsed.assumptions) ? parsed.assumptions.map(String) : [],
    findings: normalizedFindings,
  });

  return review.toObject();
}

export async function listCodeReviews({ workspaceId, repoId, query = {} }) {
  await findWorkspaceRepositoryOrThrow(workspaceId, repoId);
  const { page, limit, skip } = parsePagination(query);

  const filter = { workspaceId, repositoryId: repoId };
  const [items, total] = await Promise.all([
    CodeReview.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    CodeReview.countDocuments(filter),
  ]);

  return {
    items,
    pagination: buildPaginationMeta({ page, limit, total }),
  };
}

export async function analyzeBugOrStackTrace(
  { workspaceId, repoId, userId, branch, errorInput },
  { aiProvider = null, vectorSearchExecutor = null } = {}
) {
  const repoDoc = await findWorkspaceRepositoryOrThrow(workspaceId, repoId);
  const targetBranch = branch?.trim() || repoDoc.selectedBranch || repoDoc.defaultBranch;
  const provider = aiProvider || createAIProvider();

  const parsedFrames = parseStackTraceFrames(errorInput);
  const frameMatchedChunks = [];

  for (const frame of parsedFrames.slice(0, 4)) {
    const fileSuffix = frame.filePath.split('/').slice(-2).join('/');
    if (!fileSuffix) continue;
    const matched = await CodeChunk.find({
      workspaceId: repoDoc.workspaceId,
      repositoryId: repoDoc._id,
      branch: targetBranch,
      filePath: { $regex: `${escapeRegex(fileSuffix)}$`, $options: 'i' },
      startLine: { $lte: frame.line + 25 },
      endLine: { $gte: Math.max(1, frame.line - 25) },
    })
      .select('_id workspaceId repositoryId branch filePath language startLine endLine symbolName content')
      .limit(3)
      .lean();
    frameMatchedChunks.push(...matched);
  }

  const semanticChunks = await retrieveRelevantChunks({
    workspaceId,
    repositoryId: repoDoc._id,
    branch: targetBranch,
    query: errorInput,
    limit: 6,
    aiProvider: provider,
    vectorSearchExecutor,
  });

  const mergedMap = new Map();
  for (const chunk of [...frameMatchedChunks, ...semanticChunks]) {
    const key = `${chunk.filePath}:${chunk.startLine}-${chunk.endLine}`;
    if (!mergedMap.has(key)) {
      mergedMap.set(key, chunk);
    }
  }
  const chunks = Array.from(mergedMap.values()).slice(0, 8);
  const indexedFiles = await getIndexedFilesSummary(repoDoc._id, targetBranch, 120);

  if (chunks.length === 0) {
    throw new AppError(
      'No indexed source files matched this error or repository branch. Index the repository first.',
      400,
      'REPOSITORY_NOT_INDEXED'
    );
  }

  const systemPrompt = buildHardenedSystemPrompt(
    `You are RepoMind's debugging assistant analyzing an error/stack trace for "${repoDoc.fullName}" (branch "${targetBranch}").
Return JSON with shape:
{
  "explanation": "clear explanation of the error",
  "rootCauseHypotheses": ["hypothesis 1", "hypothesis 2"],
  "debuggingSteps": ["step 1", "step 2"],
  "suggestedFixes": [{ "filePath": "...", "startLine": 1, "endLine": 5, "explanation": "...", "code": "..." }],
  "citations": [{ "filePath": "...", "startLine": 1, "endLine": 10, "symbolName": "..." }],
  "assumptions": ["explicit assumptions"]
}`
  );

  const completion = await aiProviderCall(provider, {
    systemPrompt,
    jsonMode: true,
    messages: [
      {
        role: 'user',
        content: `Error / Stack Trace:\n${errorInput}\n\nParsed Frames:\n${JSON.stringify(parsedFrames)}\n\nRetrieved Code:\n${formatUntrustedCodeContext(chunks)}`,
      },
    ],
  });

  const parsed = completion.parsedJson || {};
  const verifiedCitations = verifyCitations(parsed.citations || [], chunks, indexedFiles);
  const suggestedFixes = (Array.isArray(parsed.suggestedFixes) ? parsed.suggestedFixes : [])
    .filter((f) => f && typeof f.filePath === 'string')
    .map((f) => {
      const startLine = Math.max(1, Number.parseInt(f.startLine, 10) || 1);
      const endLine = Math.max(startLine, Number.parseInt(f.endLine, 10) || startLine);
      const [checked] = verifyCitations(
        [{ filePath: f.filePath, startLine, endLine }],
        chunks,
        indexedFiles
      );
      return {
        filePath: f.filePath,
        startLine,
        endLine,
        explanation: String(f.explanation || ''),
        code: String(f.code || ''),
        verified: Boolean(checked?.verified),
      };
    });

  const session = await DebugSession.create({
    workspaceId: repoDoc.workspaceId,
    repositoryId: repoDoc._id,
    userId,
    branch: targetBranch,
    errorInput,
    parsedFrames,
    explanation: parsed.explanation || completion.content || 'Debugging analysis complete.',
    rootCauseHypotheses: Array.isArray(parsed.rootCauseHypotheses)
      ? parsed.rootCauseHypotheses.map(String)
      : [],
    debuggingSteps: Array.isArray(parsed.debuggingSteps) ? parsed.debuggingSteps.map(String) : [],
    suggestedFixes,
    assumptions: Array.isArray(parsed.assumptions) ? parsed.assumptions.map(String) : [],
    citations: verifiedCitations,
  });

  return session.toObject();
}

export async function listDebugSessions({ workspaceId, repoId, query = {} }) {
  await findWorkspaceRepositoryOrThrow(workspaceId, repoId);
  const { page, limit, skip } = parsePagination(query);

  const filter = { workspaceId, repositoryId: repoId };
  const [items, total] = await Promise.all([
    DebugSession.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    DebugSession.countDocuments(filter),
  ]);

  return {
    items,
    pagination: buildPaginationMeta({ page, limit, total }),
  };
}

export async function generateDocumentation(
  { workspaceId, repoId, userId, branch, subType = 'readme', targetPath = '' },
  { aiProvider = null, vectorSearchExecutor = null } = {}
) {
  const repoDoc = await findWorkspaceRepositoryOrThrow(workspaceId, repoId);
  const targetBranch = branch?.trim() || repoDoc.selectedBranch || repoDoc.defaultBranch;
  const provider = aiProvider || createAIProvider();

  const [indexedFiles, chunks] = await Promise.all([
    getIndexedFilesSummary(repoDoc._id, targetBranch, 120),
    retrieveRelevantChunks({
      workspaceId,
      repositoryId: repoDoc._id,
      branch: targetBranch,
      query: `Generate ${subType} documentation ${targetPath}`.trim(),
      pathPrefix: targetPath.trim() || undefined,
      limit: 10,
      aiProvider: provider,
      vectorSearchExecutor,
    }),
  ]);

  if (chunks.length === 0) {
    throw new AppError(
      indexedFiles.length > 0
        ? 'Indexed files exist, but no code chunks could be retrieved for this branch and path filter. Verify your vector index configuration.'
        : 'No indexed files available to generate grounded documentation. Index the repository first.',
      400,
      'REPOSITORY_NOT_INDEXED'
    );
  }

  const systemPrompt = buildHardenedSystemPrompt(
    `You are RepoMind's technical documentation generator creating ${subType} documentation for "${repoDoc.fullName}" (branch "${targetBranch}").
Document ONLY behavior supported by the indexed file outline and retrieved chunks.
Return JSON with shape:
{
  "title": "Document Title",
  "contentMarkdown": "# Markdown documentation...",
  "citations": [{ "filePath": "...", "startLine": 1, "endLine": 10, "symbolName": "..." }],
  "assumptions": ["explicit assumptions or unindexed gaps"]
}`
  );

  const completion = await aiProviderCall(provider, {
    systemPrompt,
    jsonMode: true,
    messages: [
      {
        role: 'user',
        content: `Doc Type: ${subType}\nTarget Path: ${targetPath || 'repository'}\n\nIndexed File Outline:\n${buildFilesOutlineText(indexedFiles)}\n\nRetrieved Code:\n${formatUntrustedCodeContext(chunks)}`,
      },
    ],
  });

  const parsed = completion.parsedJson || {};
  const verifiedCitations = verifyCitations(parsed.citations || [], chunks, indexedFiles);

  const artifact = await GeneratedArtifact.create({
    workspaceId: repoDoc.workspaceId,
    repositoryId: repoDoc._id,
    createdBy: userId,
    branch: targetBranch,
    artifactType: 'documentation',
    subType,
    targetPath: targetPath.trim(),
    title: parsed.title || `${subType.toUpperCase()} Documentation`,
    contentMarkdown: parsed.contentMarkdown || completion.content || '',
    assumptions: Array.isArray(parsed.assumptions) ? parsed.assumptions.map(String) : [],
    citations: verifiedCitations,
  });

  return artifact.toObject();
}

export async function generateUnitTestSuggestions(
  { workspaceId, repoId, userId, branch, targetPath, framework = 'auto' },
  { aiProvider = null, vectorSearchExecutor = null } = {}
) {
  const repoDoc = await findWorkspaceRepositoryOrThrow(workspaceId, repoId);
  const targetBranch = branch?.trim() || repoDoc.selectedBranch || repoDoc.defaultBranch;
  const provider = aiProvider || createAIProvider();

  const cleanTarget = targetPath.trim();
  let chunks = await CodeChunk.find({
    workspaceId: repoDoc.workspaceId,
    repositoryId: repoDoc._id,
    branch: targetBranch,
    filePath: { $regex: escapeRegex(cleanTarget), $options: 'i' },
  })
    .sort({ chunkIndex: 1 })
    .limit(10)
    .lean();

  if (chunks.length === 0) {
    chunks = await retrieveRelevantChunks({
      workspaceId,
      repositoryId: repoDoc._id,
      branch: targetBranch,
      query: `unit tests for ${cleanTarget}`,
      limit: 6,
      aiProvider: provider,
      vectorSearchExecutor,
    });
  }

  if (chunks.length === 0) {
    throw new AppError(
      'Target source file is not indexed yet. Index the repository first.',
      400,
      'REPOSITORY_NOT_INDEXED'
    );
  }

  const indexedFiles = await getIndexedFilesSummary(repoDoc._id, targetBranch, 120);
  let resolvedFramework = framework;
  if (resolvedFramework === 'auto') {
    const pkgChunk = await CodeChunk.findOne({
      workspaceId: repoDoc.workspaceId,
      repositoryId: repoDoc._id,
      branch: targetBranch,
      filePath: { $regex: /package\.json$/i },
    }).lean();
    if (pkgChunk?.content?.includes('vitest')) resolvedFramework = 'vitest';
    else if (pkgChunk?.content?.includes('jest')) resolvedFramework = 'jest';
    else if (chunks[0]?.language === 'python') resolvedFramework = 'pytest';
    else resolvedFramework = 'jest';
  }

  const systemPrompt = buildHardenedSystemPrompt(
    `You are RepoMind's unit-test suggestion assistant for "${repoDoc.fullName}" (branch "${targetBranch}").
Suggest practical unit tests, edge cases, and boundary conditions using "${resolvedFramework}" based ONLY on the retrieved source code.
Return JSON with shape:
{
  "title": "Unit Test Suggestions: ...",
  "contentMarkdown": "# Markdown with test cases and code blocks...",
  "citations": [{ "filePath": "...", "startLine": 1, "endLine": 10, "symbolName": "..." }],
  "assumptions": ["mocking/runtime assumptions"]
}`
  );

  const completion = await aiProviderCall(provider, {
    systemPrompt,
    jsonMode: true,
    messages: [
      {
        role: 'user',
        content: `Target: ${cleanTarget}\nFramework: ${resolvedFramework}\n\n${formatUntrustedCodeContext(chunks)}`,
      },
    ],
  });

  const parsed = completion.parsedJson || {};
  const verifiedCitations = verifyCitations(parsed.citations || [], chunks, indexedFiles);

  const artifact = await GeneratedArtifact.create({
    workspaceId: repoDoc.workspaceId,
    repositoryId: repoDoc._id,
    createdBy: userId,
    branch: targetBranch,
    artifactType: 'tests',
    subType: 'unit_tests',
    targetPath: cleanTarget,
    framework: resolvedFramework,
    title: parsed.title || `Unit Test Suggestions: ${cleanTarget}`,
    contentMarkdown: parsed.contentMarkdown || completion.content || '',
    assumptions: Array.isArray(parsed.assumptions) ? parsed.assumptions.map(String) : [],
    citations: verifiedCitations,
  });

  return artifact.toObject();
}

export async function listGeneratedArtifacts({ workspaceId, repoId, artifactType, query = {} }) {
  await findWorkspaceRepositoryOrThrow(workspaceId, repoId);
  const { page, limit, skip } = parsePagination(query);

  const filter = { workspaceId, repositoryId: repoId };
  if (artifactType) {
    filter.artifactType = artifactType;
  }

  const [items, total] = await Promise.all([
    GeneratedArtifact.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    GeneratedArtifact.countDocuments(filter),
  ]);

  return {
    items,
    pagination: buildPaginationMeta({ page, limit, total }),
  };
}

async function aiProviderCall(provider, params) {
  return provider.generateChatCompletion(params);
}
