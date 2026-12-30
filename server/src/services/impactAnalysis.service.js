import { createAIProvider } from '../ai/aiFactory.js';
import {
  buildHardenedSystemPrompt,
  formatUntrustedCodeContext,
} from '../ai/promptGuard.js';
import { CodeChunk } from '../models/CodeChunk.js';
import { ImpactAnalysis } from '../models/ImpactAnalysis.js';
import { RepoFile } from '../models/RepoFile.js';
import {
  buildFileDependencyGraph,
  findSymbolReferencesInChunks,
} from '../parsers/importResolver.js';
import { AppError } from '../utils/AppError.js';
import { buildPaginationMeta, parsePagination } from '../utils/pagination.js';
import { findWorkspaceRepositoryOrThrow } from './repository.service.js';

const MAX_TRAVERSAL_DEPTH = 4;

function computeFileSeverity(depth, isTargetExported, totalDirectDependents) {
  if (depth === 1) {
    if (totalDirectDependents >= 5 || isTargetExported) return 'high';
    return 'medium';
  }
  if (depth === 2) return 'medium';
  return 'low';
}

function computeOverallSeverity({ directCount, transitiveCount, referenceCount }) {
  const totalAffected = directCount + transitiveCount;
  if (directCount >= 8 || totalAffected >= 15) return 'critical';
  if (directCount >= 4 || totalAffected >= 7) return 'high';
  if (directCount >= 1 || referenceCount >= 2) return 'medium';
  if (transitiveCount >= 1 || referenceCount >= 1) return 'low';
  return 'none';
}

function normalizeAiSeverity(raw) {
  const val = String(raw || '').toLowerCase();
  return ['critical', 'high', 'medium', 'low', 'info'].includes(val) ? val : 'medium';
}

export async function getImpactTargets({ workspaceId, repoId, branch }) {
  const repoDoc = await findWorkspaceRepositoryOrThrow(workspaceId, repoId);
  const targetBranch = branch?.trim() || repoDoc.selectedBranch || repoDoc.defaultBranch;

  const files = await RepoFile.find({
    workspaceId: repoDoc.workspaceId,
    repositoryId: repoDoc._id,
    branch: targetBranch,
  })
    .select('filePath language lineCount exports imports symbols')
    .sort({ filePath: 1 })
    .limit(400)
    .lean();

  const graph = buildFileDependencyGraph(files);

  return {
    branch: targetBranch,
    indexedFileCount: files.length,
    files: files.map((f) => ({
      filePath: f.filePath,
      language: f.language,
      lineCount: f.lineCount,
      exports: f.exports || [],
      symbols: (f.symbols || []).map((s) => ({
        name: s.name,
        type: s.type,
        startLine: s.startLine,
        endLine: s.endLine,
      })),
      directImportCount: graph.outgoing.get(f.filePath)?.size || 0,
      directDependentCount: graph.incoming.get(f.filePath)?.size || 0,
    })),
  };
}

export async function runCodeImpactAnalysis(
  {
    workspaceId,
    repoId,
    userId,
    branch,
    targetType = 'file',
    targetPath,
    targetSymbol = null,
    includeAi = false,
  },
  { aiProvider = null } = {}
) {
  const repoDoc = await findWorkspaceRepositoryOrThrow(workspaceId, repoId);
  const targetBranch = branch?.trim() || repoDoc.selectedBranch || repoDoc.defaultBranch;
  const cleanTargetPath = String(targetPath || '').replace(/\\/g, '/').replace(/^\/+/, '').trim();
  const cleanSymbol = targetSymbol ? String(targetSymbol).trim() : null;

  if (targetType === 'symbol' && !cleanSymbol) {
    throw new AppError(
      'targetSymbol is required when targetType is symbol',
      400,
      'VALIDATION_ERROR'
    );
  }

  const repoFiles = await RepoFile.find({
    workspaceId: repoDoc.workspaceId,
    repositoryId: repoDoc._id,
    branch: targetBranch,
  })
    .select('filePath language imports exports symbols lineCount')
    .lean();

  if (repoFiles.length === 0) {
    throw new AppError(
      'No indexed files found for this branch. Run repository indexing first.',
      400,
      'REPOSITORY_NOT_INDEXED'
    );
  }

  const graph = buildFileDependencyGraph(repoFiles);
  const targetFile = graph.fileMap.get(cleanTargetPath);
  if (!targetFile) {
    throw new AppError(
      `Target file '${cleanTargetPath}' was not found in the indexed files for branch '${targetBranch}'.`,
      404,
      'TARGET_FILE_NOT_FOUND'
    );
  }

  let matchedSymbol = null;
  if (cleanSymbol) {
    matchedSymbol =
      (targetFile.symbols || []).find((s) => s.name === cleanSymbol) || null;
  }

  // BFS traversal over reverse import edges (files depending on targetPath)
  const visited = new Set([cleanTargetPath]);
  const queue = [{ filePath: cleanTargetPath, depth: 0, via: null }];
  const directDependentsList = [];
  const transitiveDependentsList = [];
  const directSet = graph.incoming.get(cleanTargetPath) || new Set();

  while (queue.length > 0) {
    const current = queue.shift();
    if (current.depth >= MAX_TRAVERSAL_DEPTH) continue;

    const incomingFiles = graph.incoming.get(current.filePath) || new Set();
    for (const depPath of incomingFiles) {
      if (visited.has(depPath)) continue;
      visited.add(depPath);
      const nextDepth = current.depth + 1;
      const depMeta = graph.fileMap.get(depPath);
      const item = {
        filePath: depPath,
        language: depMeta?.language || 'unknown',
        relationshipType: nextDepth === 1 ? 'direct_import' : 'transitive_import',
        depth: nextDepth,
        importedVia: nextDepth === 1 ? cleanTargetPath : current.filePath,
        importedSymbols:
          nextDepth === 1
            ? cleanSymbol
              ? [cleanSymbol]
              : (targetFile.exports || []).slice(0, 10)
            : [],
        impactSeverity: computeFileSeverity(
          nextDepth,
          (targetFile.exports || []).length > 0,
          directSet.size
        ),
        reason:
          nextDepth === 1
            ? `Directly imports ${cleanTargetPath}`
            : `Transitively depends on ${cleanTargetPath} via ${current.filePath} (depth ${nextDepth})`,
        verificationStatus: 'verified_ast',
      };
      if (nextDepth === 1) {
        directDependentsList.push(item);
      } else {
        transitiveDependentsList.push(item);
      }
      queue.push({ filePath: depPath, depth: nextDepth, via: current.filePath });
    }
  }

  // Gather verified symbol references in dependent files + target file (or all chunks if symbol selected)
  const chunkFilter = {
    workspaceId: repoDoc.workspaceId,
    repositoryId: repoDoc._id,
    branch: targetBranch,
  };
  if (!cleanSymbol) {
    chunkFilter.filePath = {
      $in: [cleanTargetPath, ...directDependentsList.map((d) => d.filePath)],
    };
  }

  const chunks = await CodeChunk.find(chunkFilter)
    .select('filePath startLine endLine symbolName content')
    .limit(200)
    .lean();

  let references = [];
  if (cleanSymbol) {
    references = findSymbolReferencesInChunks(
      cleanSymbol,
      chunks,
      cleanTargetPath,
      matchedSymbol?.startLine || null
    );
  } else if ((targetFile.exports || []).length > 0) {
    const depChunks = chunks.filter((c) => c.filePath !== cleanTargetPath);
    for (const expName of targetFile.exports.slice(0, 6)) {
      if (expName === 'default') continue;
      const found = findSymbolReferencesInChunks(expName, depChunks);
      references.push(...found.slice(0, 15));
    }
  }

  // Add any file that references the symbol directly even if import resolution didn't link it
  const alreadyListed = new Set([
    cleanTargetPath,
    ...directDependentsList.map((d) => d.filePath),
    ...transitiveDependentsList.map((d) => d.filePath),
  ]);
  const symbolRefDependents = [];
  if (cleanSymbol) {
    const refCounts = new Map();
    for (const ref of references) {
      if (alreadyListed.has(ref.filePath)) continue;
      refCounts.set(ref.filePath, (refCounts.get(ref.filePath) || 0) + 1);
    }
    for (const [refFile, count] of refCounts.entries()) {
      const meta = graph.fileMap.get(refFile);
      symbolRefDependents.push({
        filePath: refFile,
        language: meta?.language || 'unknown',
        relationshipType: 'symbol_reference',
        depth: 1,
        importedVia: null,
        importedSymbols: [cleanSymbol],
        impactSeverity: count >= 3 ? 'medium' : 'low',
        reason: `Contains ${count} verified reference(s) to symbol '${cleanSymbol}'`,
        verificationStatus: 'verified_ast',
      });
    }
  }

  const dependentFiles = [
    ...directDependentsList,
    ...symbolRefDependents,
    ...transitiveDependentsList,
  ];
  const maxDepth = dependentFiles.reduce((max, d) => Math.max(max, d.depth || 1), 0);
  const directCount = directDependentsList.length + symbolRefDependents.length;
  const overallSeverity = computeOverallSeverity({
    directCount,
    transitiveCount: transitiveDependentsList.length,
    referenceCount: references.length,
  });

  // Optional AI-inferred secondary impact hypotheses (strictly separated from verified_ast)
  let aiInferredImpacts = [];
  let aiAssumptions = [];
  let aiUsed = false;
  let aiNote = 'AI-inferred impact analysis was not requested.';

  if (includeAi) {
    try {
      const provider = aiProvider || createAIProvider();
      const targetChunks = chunks.filter((c) => c.filePath === cleanTargetPath).slice(0, 6);
      const contextChunks = [
        ...targetChunks,
        ...chunks.filter((c) => c.filePath !== cleanTargetPath).slice(0, 4),
      ];

      if (contextChunks.length > 0) {
        const systemPrompt = buildHardenedSystemPrompt(
          `You are RepoMind's code impact analyst. Identify indirect or behavioral impacts (API contracts, shared state, config, runtime side effects, tests) that AST import graphs alone cannot confirm.
Label every item as an inferred hypothesis, never a guaranteed defect.
Return JSON with shape:
{
  "inferredImpacts": [
    { "filePath": "path or empty", "component": "area/contract", "severity": "critical|high|medium|low|info", "explanation": "..." }
  ],
  "assumptions": ["explicit assumption 1"]
}`
        );

        const completion = await provider.generateChatCompletion({
          systemPrompt,
          jsonMode: true,
          messages: [
            {
              role: 'user',
              content: `Target: ${cleanTargetPath}${cleanSymbol ? ` (symbol: ${cleanSymbol})` : ''}\nVerified Direct Dependents: ${directDependentsList.map((d) => d.filePath).join(', ') || 'none'}\n\n${formatUntrustedCodeContext(contextChunks)}`,
            },
          ],
        });

        const parsed = completion.parsedJson || {};
        const rawList = Array.isArray(parsed.inferredImpacts)
          ? parsed.inferredImpacts
          : Array.isArray(parsed.findings)
            ? parsed.findings
            : [];
        aiInferredImpacts = rawList
          .filter((item) => item && (item.component || item.title) && (item.explanation || item.description))
          .slice(0, 8)
          .map((item) => ({
            filePath: String(item.filePath || ''),
            component: String(item.component || item.title),
            severity: normalizeAiSeverity(item.severity),
            explanation: String(item.explanation || item.description),
            verificationStatus: 'ai_inferred',
          }));
        aiAssumptions = Array.isArray(parsed.assumptions)
          ? parsed.assumptions.map(String).slice(0, 6)
          : [];
        aiUsed = true;
        aiNote =
          'AI-inferred impacts are probabilistic hypotheses separated from verified AST relationships.';
      } else {
        aiNote = 'No code chunks were available to run AI-inferred impact analysis.';
      }
    } catch (error) {
      aiUsed = false;
      aiNote = `AI-inferred analysis unavailable (${error.message}). Showing verified AST relationships only.`;
    }
  }

  const label = cleanSymbol ? `${cleanTargetPath}#${cleanSymbol}` : cleanTargetPath;
  const summary =
    dependentFiles.length === 0 && references.length === 0
      ? `No verified downstream dependents or references found for ${label} among ${repoFiles.length} indexed file(s).`
      : `Changes to ${label} have ${overallSeverity} impact: ${directCount} direct dependent(s), ${transitiveDependentsList.length} transitive dependent(s), and ${references.length} verified reference(s).`;

  const saved = await ImpactAnalysis.create({
    workspaceId: repoDoc.workspaceId,
    repositoryId: repoDoc._id,
    branch: targetBranch,
    createdBy: userId || null,
    targetType: cleanSymbol ? 'symbol' : 'file',
    targetPath: cleanTargetPath,
    targetSymbol: cleanSymbol,
    summary,
    overallSeverity,
    exports: targetFile.exports || [],
    imports: targetFile.imports || [],
    resolvedImports: Array.from(graph.outgoing.get(cleanTargetPath) || []),
    references,
    dependentFiles,
    aiInferredImpacts,
    aiAssumptions,
    aiUsed,
    aiNote,
    stats: {
      directDependents: directCount,
      transitiveDependents: transitiveDependentsList.length,
      referenceCount: references.length,
      affectedFilesCount: dependentFiles.length,
      maxDepth,
      unresolvedImportsCount: graph.unresolvedCount.get(cleanTargetPath) || 0,
    },
  });

  return saved.toObject();
}

export async function listImpactAnalyses({ workspaceId, repoId, query = {} }) {
  await findWorkspaceRepositoryOrThrow(workspaceId, repoId);
  const { page, limit, skip } = parsePagination(query);

  const filter = { workspaceId, repositoryId: repoId };
  const [items, total] = await Promise.all([
    ImpactAnalysis.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    ImpactAnalysis.countDocuments(filter),
  ]);

  return {
    items,
    pagination: buildPaginationMeta({ page, limit, total }),
  };
}
