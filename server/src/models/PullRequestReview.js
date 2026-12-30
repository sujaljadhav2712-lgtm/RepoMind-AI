import mongoose from 'mongoose';

const prFindingSchema = new mongoose.Schema(
  {
    fingerprint: { type: String, required: true },
    title: { type: String, required: true },
    severity: {
      type: String,
      enum: ['critical', 'high', 'medium', 'low', 'info'],
      required: true,
    },
    category: {
      type: String,
      enum: ['bug', 'security', 'performance', 'quality', 'maintainability'],
      required: true,
    },
    filePath: { type: String, required: true },
    startLine: { type: Number, required: true, min: 1 },
    endLine: { type: Number, required: true, min: 1 },
    explanation: { type: String, required: true },
    recommendation: { type: String, default: '' },
    suggestedFix: { type: String, default: '' },
    verificationStatus: {
      type: String,
      enum: ['verified_diff', 'verified_ast', 'ai_inferred'],
      required: true,
      default: 'ai_inferred',
    },
    resolutionStatus: {
      type: String,
      enum: ['open', 'resolved', 'dismissed'],
      default: 'open',
    },
    resolvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    resolvedAt: { type: Date, default: null },
    publishedToGitHub: { type: Boolean, default: false },
    publishedAt: { type: Date, default: null },
    githubCommentId: { type: Number, default: null },
    githubCommentUrl: { type: String, default: null },
  },
  { _id: true }
);

const pullRequestReviewSchema = new mongoose.Schema(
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
    pullNumber: {
      type: Number,
      required: true,
      min: 1,
    },
    prTitle: { type: String, default: '' },
    prState: { type: String, default: 'open' },
    baseBranch: { type: String, default: '' },
    headBranch: { type: String, default: '' },
    headSha: { type: String, default: null },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    status: {
      type: String,
      enum: ['queued', 'running', 'completed', 'failed'],
      default: 'queued',
    },
    errorMessage: { type: String, default: null },
    bullmqJobId: { type: String, default: null },
    summary: { type: String, default: '' },
    assumptions: { type: [String], default: [] },
    filesAnalyzedCount: { type: Number, default: 0 },
    duplicateSkippedCount: { type: Number, default: 0 },
    findings: { type: [prFindingSchema], default: [] },
    reviewPublishedToGitHub: { type: Boolean, default: false },
    githubReviewId: { type: Number, default: null },
    githubReviewEvent: { type: String, default: null },
    githubReviewUrl: { type: String, default: null },
    githubReviewPublishedAt: { type: Date, default: null },
    githubReviewPublishedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    analyzedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

pullRequestReviewSchema.index({ workspaceId: 1, repositoryId: 1, pullNumber: 1, createdAt: -1 });
pullRequestReviewSchema.index({ workspaceId: 1, repositoryId: 1, createdAt: -1 });

export const PullRequestReview = mongoose.model('PullRequestReview', pullRequestReviewSchema);
