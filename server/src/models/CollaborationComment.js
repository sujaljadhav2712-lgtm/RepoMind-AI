import mongoose from 'mongoose';

const collaborationCommentSchema = new mongoose.Schema(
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
    targetType: {
      type: String,
      enum: ['repository', 'pr', 'pr_finding'],
      required: true,
      default: 'repository',
    },
    pullNumber: { type: Number, default: null },
    prReviewId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PullRequestReview',
      default: null,
    },
    findingId: { type: String, default: null },
    authorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    authorName: { type: String, required: true },
    authorEmail: { type: String, default: '' },
    body: {
      type: String,
      required: true,
      trim: true,
      maxlength: 4000,
    },
    mentions: {
      type: [mongoose.Schema.Types.ObjectId],
      ref: 'User',
      default: [],
    },
    status: {
      type: String,
      enum: ['open', 'resolved'],
      default: 'open',
    },
    resolvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    resolvedAt: { type: Date, default: null },
    editedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

collaborationCommentSchema.index({
  workspaceId: 1,
  repositoryId: 1,
  targetType: 1,
  pullNumber: 1,
  createdAt: -1,
});

export const CollaborationComment = mongoose.model(
  'CollaborationComment',
  collaborationCommentSchema
);
