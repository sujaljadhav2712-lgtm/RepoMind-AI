import mongoose from 'mongoose';

const vulnerabilitySchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    source: { type: String, default: 'osv.dev' },
    severity: {
      type: String,
      enum: ['critical', 'high', 'medium', 'low', 'unknown'],
      default: 'unknown',
    },
    summary: { type: String, default: '' },
    fixedVersion: { type: String, default: null },
    url: { type: String, default: null },
    verified: { type: Boolean, default: true },
  },
  { _id: false }
);

const dependencyItemSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    ecosystem: { type: String, required: true },
    manifestPath: { type: String, required: true },
    specVersion: { type: String, default: '' },
    resolvedVersion: { type: String, default: null },
    latestVersion: { type: String, default: null },
    dependencyType: {
      type: String,
      enum: ['direct', 'dev', 'peer', 'optional', 'transitive'],
      default: 'direct',
    },
    isOutdated: { type: Boolean, default: null },
    updateType: {
      type: String,
      enum: ['major', 'minor', 'patch', 'unknown', null],
      default: null,
    },
    parentPackages: { type: [String], default: [] },
    registryVerified: { type: Boolean, default: false },
    vulnerabilities: { type: [vulnerabilitySchema], default: [] },
  },
  { _id: false }
);

const manifestSummarySchema = new mongoose.Schema(
  {
    filePath: { type: String, required: true },
    ecosystem: { type: String, required: true },
    format: { type: String, required: true },
    isLockfile: { type: Boolean, default: false },
    name: { type: String, default: null },
    version: { type: String, default: null },
    dependencyCount: { type: Number, default: 0 },
    parseError: { type: String, default: null },
  },
  { _id: false }
);

const dependencyEdgeSchema = new mongoose.Schema(
  {
    from: { type: String, required: true },
    to: { type: String, required: true },
    manifestPath: { type: String, required: true },
  },
  { _id: false }
);

const dependencyAnalysisSchema = new mongoose.Schema(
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
    analyzedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    treeSha: {
      type: String,
      default: null,
    },
    status: {
      type: String,
      enum: ['idle', 'queued', 'running', 'completed', 'failed'],
      default: 'idle',
    },
    errorMessage: {
      type: String,
      default: null,
    },
    manifests: { type: [manifestSummarySchema], default: [] },
    dependencies: { type: [dependencyItemSchema], default: [] },
    edges: { type: [dependencyEdgeSchema], default: [] },
    stats: {
      totalManifests: { type: Number, default: 0 },
      totalLockfiles: { type: Number, default: 0 },
      totalDependencies: { type: Number, default: 0 },
      directCount: { type: Number, default: 0 },
      devCount: { type: Number, default: 0 },
      peerCount: { type: Number, default: 0 },
      optionalCount: { type: Number, default: 0 },
      transitiveCount: { type: Number, default: 0 },
      outdatedCount: { type: Number, default: 0 },
      vulnerabilityCount: { type: Number, default: 0 },
      vulnerablePackageCount: { type: Number, default: 0 },
      ecosystems: { type: [String], default: [] },
    },
    registryCheckStatus: {
      type: String,
      enum: ['verified', 'partial', 'skipped', 'unavailable'],
      default: 'skipped',
    },
    registryCheckNote: { type: String, default: '' },
    vulnerabilityCheckStatus: {
      type: String,
      enum: ['verified', 'partial', 'skipped', 'unavailable'],
      default: 'skipped',
    },
    vulnerabilityCheckNote: { type: String, default: '' },
    analyzedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

dependencyAnalysisSchema.index(
  { workspaceId: 1, repositoryId: 1, branch: 1 },
  { unique: true }
);

export const DependencyAnalysis = mongoose.model('DependencyAnalysis', dependencyAnalysisSchema);
