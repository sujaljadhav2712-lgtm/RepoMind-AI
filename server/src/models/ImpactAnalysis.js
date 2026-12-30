import mongoose from 'mongoose';

const referenceSchema = new mongoose.Schema(
  {
    filePath: { type: String, required: true },
    line: { type: Number, required: true },
    context: { type: String, default: '' },
    verificationStatus: {
      type: String,
      enum: ['verified_ast'],
      default: 'verified_ast',
    },
  },
  { _id: false }
);

const dependentFileSchema = new mongoose.Schema(
  {
    filePath: { type: String, required: true },
    language: { type: String, default: 'unknown' },
    relationshipType: {
      type: String,
      enum: ['direct_import', 'transitive_import', 'symbol_reference'],
      required: true,
    },
    depth: { type: Number, default: 1 },
    importedVia: { type: String, default: null },
    importedSymbols: { type: [String], default: [] },
    impactSeverity: {
      type: String,
      enum: ['critical', 'high', 'medium', 'low'],
      required: true,
    },
    reason: { type: String, required: true },
    verificationStatus: {
      type: String,
      enum: ['verified_ast'],
      default: 'verified_ast',
    },
  },
  { _id: false }
);

const aiImpactSchema = new mongoose.Schema(
  {
    filePath: { type: String, default: '' },
    component: { type: String, required: true },
    severity: {
      type: String,
      enum: ['critical', 'high', 'medium', 'low', 'info'],
      default: 'medium',
    },
    explanation: { type: String, required: true },
    verificationStatus: {
      type: String,
      enum: ['ai_inferred'],
      default: 'ai_inferred',
    },
  },
  { _id: false }
);

const impactAnalysisSchema = new mongoose.Schema(
  {
    workspaceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Workspace',
      required: true,
    },
    repositoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Repository',
      required: true,
    },
    branch: {
      type: String,
      required: true,
      trim: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    targetType: {
      type: String,
      enum: ['file', 'symbol'],
      required: true,
    },
    targetPath: {
      type: String,
      required: true,
      trim: true,
    },
    targetSymbol: {
      type: String,
      default: null,
      trim: true,
    },
    summary: { type: String, required: true },
    overallSeverity: {
      type: String,
      enum: ['critical', 'high', 'medium', 'low', 'none'],
      default: 'none',
    },
    exports: { type: [String], default: [] },
    imports: { type: [String], default: [] },
    resolvedImports: { type: [String], default: [] },
    references: { type: [referenceSchema], default: [] },
    dependentFiles: { type: [dependentFileSchema], default: [] },
    aiInferredImpacts: { type: [aiImpactSchema], default: [] },
    aiAssumptions: { type: [String], default: [] },
    aiUsed: { type: Boolean, default: false },
    aiNote: { type: String, default: '' },
    stats: {
      directDependents: { type: Number, default: 0 },
      transitiveDependents: { type: Number, default: 0 },
      referenceCount: { type: Number, default: 0 },
      affectedFilesCount: { type: Number, default: 0 },
      maxDepth: { type: Number, default: 0 },
      unresolvedImportsCount: { type: Number, default: 0 },
    },
  },
  { timestamps: true }
);

impactAnalysisSchema.index({ workspaceId: 1, repositoryId: 1, createdAt: -1 });
impactAnalysisSchema.index({ workspaceId: 1, repositoryId: 1, branch: 1, targetPath: 1 });

export const ImpactAnalysis = mongoose.model('ImpactAnalysis', impactAnalysisSchema);
