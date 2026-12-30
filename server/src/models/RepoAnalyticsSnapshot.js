import mongoose from 'mongoose';

const languageStatSchema = new mongoose.Schema(
  {
    language: { type: String, required: true },
    fileCount: { type: Number, default: 0 },
    lineCount: { type: Number, default: 0 },
    sizeBytes: { type: Number, default: 0 },
    percentage: { type: Number, default: 0 },
  },
  { _id: false }
);

const directoryStatSchema = new mongoose.Schema(
  {
    directory: { type: String, required: true },
    fileCount: { type: Number, default: 0 },
    lineCount: { type: Number, default: 0 },
    sizeBytes: { type: Number, default: 0 },
  },
  { _id: false }
);

const weeklyCommitSchema = new mongoose.Schema(
  {
    weekStart: { type: String, required: true },
    count: { type: Number, default: 0 },
  },
  { _id: false }
);

const contributorSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    login: { type: String, default: null },
    avatarUrl: { type: String, default: null },
    commits: { type: Number, default: 0 },
    percentage: { type: Number, default: 0 },
  },
  { _id: false }
);

const healthFactorSchema = new mongoose.Schema(
  {
    key: { type: String, required: true },
    label: { type: String, required: true },
    status: {
      type: String,
      enum: ['good', 'warning', 'critical', 'unavailable'],
      required: true,
    },
    detail: { type: String, required: true },
  },
  { _id: false }
);

const repoAnalyticsSnapshotSchema = new mongoose.Schema(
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
    generatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    commitSha: { type: String, default: null },
    status: {
      type: String,
      enum: ['idle', 'queued', 'running', 'completed', 'failed'],
      default: 'completed',
    },
    errorMessage: { type: String, default: null },
    summary: {
      totalFiles: { type: Number, default: 0 },
      indexedFiles: { type: Number, default: 0 },
      totalCodeBytes: { type: Number, default: 0 },
      totalLines: { type: Number, default: 0 },
      totalChunks: { type: Number, default: 0 },
      totalDirectories: { type: Number, default: 0 },
      maxDirectoryDepth: { type: Number, default: 0 },
      averageFileLines: { type: Number, default: 0 },
      dataSource: { type: String, default: 'indexed_files' },
    },
    languageDistribution: { type: [languageStatSchema], default: [] },
    directoryBreakdown: { type: [directoryStatSchema], default: [] },
    indexingStats: {
      indexingStatus: { type: String, default: 'idle' },
      lastIndexedAt: { type: Date, default: null },
      totalJobs: { type: Number, default: 0 },
      completedJobs: { type: Number, default: 0 },
      failedJobs: { type: Number, default: 0 },
      cancelledJobs: { type: Number, default: 0 },
      indexedFiles: { type: Number, default: 0 },
      skippedFiles: { type: Number, default: 0 },
      totalChunks: { type: Number, default: 0 },
    },
    commitActivity: {
      available: { type: Boolean, default: false },
      sampledCommits: { type: Number, default: 0 },
      lastCommitDate: { type: String, default: null },
      weekly: { type: [weeklyCommitSchema], default: [] },
      note: { type: String, default: '' },
    },
    contributors: { type: [contributorSchema], default: [] },
    health: {
      score: { type: Number, default: null },
      status: {
        type: String,
        enum: ['healthy', 'needs_attention', 'at_risk', 'insufficient_data'],
        default: 'insufficient_data',
      },
      summary: { type: String, default: '' },
      factors: { type: [healthFactorSchema], default: [] },
      unavailableSignals: { type: [String], default: [] },
    },
    computedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

repoAnalyticsSnapshotSchema.index(
  { workspaceId: 1, repositoryId: 1, branch: 1 },
  { unique: true }
);

export const RepoAnalyticsSnapshot = mongoose.model(
  'RepoAnalyticsSnapshot',
  repoAnalyticsSnapshotSchema
);
