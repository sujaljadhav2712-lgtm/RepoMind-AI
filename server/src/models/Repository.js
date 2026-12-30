import mongoose from 'mongoose';

export const SYNC_STATUSES = Object.freeze({
  IDLE: 'idle',
  QUEUED: 'queued',
  SYNCING: 'syncing',
  COMPLETED: 'completed',
  FAILED: 'failed',
});

export const INDEXING_STATUSES = Object.freeze({
  IDLE: 'idle',
  QUEUED: 'queued',
  INDEXING: 'indexing',
  COMPLETED: 'completed',
  FAILED: 'failed',
  CANCELLED: 'cancelled',
});

const repositorySchema = new mongoose.Schema(
  {
    workspaceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Workspace',
      required: true,
    },
    importedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    githubRepoId: {
      type: Number,
      required: true,
    },
    owner: {
      type: String,
      required: true,
      trim: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    fullName: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      default: '',
    },
    isPrivate: {
      type: Boolean,
      default: false,
    },
    htmlUrl: {
      type: String,
      default: '',
    },
    defaultBranch: {
      type: String,
      default: 'main',
      trim: true,
    },
    selectedBranch: {
      type: String,
      default: 'main',
      trim: true,
    },
    language: {
      type: String,
      default: 'Unknown',
    },
    starsCount: {
      type: Number,
      default: 0,
    },
    forksCount: {
      type: Number,
      default: 0,
    },
    openIssuesCount: {
      type: Number,
      default: 0,
    },
    sizeKb: {
      type: Number,
      default: 0,
    },
    lastCommitSha: {
      type: String,
      default: null,
    },
    lastCommitMessage: {
      type: String,
      default: null,
    },
    lastSyncedAt: {
      type: Date,
      default: null,
    },
    syncStatus: {
      type: String,
      enum: Object.values(SYNC_STATUSES),
      default: SYNC_STATUSES.IDLE,
    },
    syncError: {
      type: String,
      default: null,
    },
    latestJobId: {
      type: String,
      default: null,
    },

    // Phase 3: Indexing metadata
    indexingStatus: {
      type: String,
      enum: Object.values(INDEXING_STATUSES),
      default: INDEXING_STATUSES.IDLE,
    },
    indexingProgress: {
      type: Number,
      min: 0,
      max: 100,
      default: 0,
    },
    indexingStage: {
      type: String,
      default: null,
    },
    indexingError: {
      type: String,
      default: null,
    },
    indexingJobId: {
      type: String,
      default: null,
    },
    lastIndexedAt: {
      type: Date,
      default: null,
    },
    lastIndexedCommitSha: {
      type: String,
      default: null,
    },
    indexingStats: {
      totalFiles: { type: Number, default: 0 },
      indexedFiles: { type: Number, default: 0 },
      skippedFiles: { type: Number, default: 0 },
      totalChunks: { type: Number, default: 0 },
      failedFiles: { type: Number, default: 0 },
    },
  },
  {
    timestamps: true,
  }
);

repositorySchema.index({ workspaceId: 1, githubRepoId: 1 }, { unique: true });
repositorySchema.index({ workspaceId: 1, fullName: 1 }, { unique: true });
repositorySchema.index({ workspaceId: 1, syncStatus: 1 });
repositorySchema.index({ workspaceId: 1, indexingStatus: 1 });
repositorySchema.index({ workspaceId: 1, createdAt: -1 });

export const Repository = mongoose.model('Repository', repositorySchema);
