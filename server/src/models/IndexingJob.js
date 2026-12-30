import mongoose from 'mongoose';

export const INDEXING_JOB_STATUSES = Object.freeze({
  QUEUED: 'queued',
  RUNNING: 'running',
  COMPLETED: 'completed',
  FAILED: 'failed',
  CANCELLED: 'cancelled',
});

const indexingJobSchema = new mongoose.Schema(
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
    triggeredBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    branch: {
      type: String,
      required: true,
      trim: true,
    },
    mode: {
      type: String,
      enum: ['incremental', 'full'],
      default: 'incremental',
    },
    bullmqJobId: {
      type: String,
      default: null,
    },
    status: {
      type: String,
      enum: Object.values(INDEXING_JOB_STATUSES),
      default: INDEXING_JOB_STATUSES.QUEUED,
    },
    progress: {
      type: Number,
      min: 0,
      max: 100,
      default: 0,
    },
    stage: {
      type: String,
      default: 'queued',
    },
    cancelRequested: {
      type: Boolean,
      default: false,
    },
    stats: {
      totalFiles: { type: Number, default: 0 },
      processedFiles: { type: Number, default: 0 },
      skippedUnchanged: { type: Number, default: 0 },
      removedFiles: { type: Number, default: 0 },
      failedFiles: { type: Number, default: 0 },
      chunksCreated: { type: Number, default: 0 },
    },
    errorMessage: {
      type: String,
      default: null,
    },
    startedAt: {
      type: Date,
      default: null,
    },
    completedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

indexingJobSchema.index({ repositoryId: 1, createdAt: -1 });
indexingJobSchema.index({ workspaceId: 1, status: 1 });

export const IndexingJob = mongoose.model('IndexingJob', indexingJobSchema);
