import mongoose from 'mongoose';

const findingSchema = new mongoose.Schema(
  {
    title: { type: String, required: true },
    severity: {
      type: String,
      enum: ['critical', 'high', 'medium', 'low', 'info'],
      required: true,
    },
    category: {
      type: String,
      enum: ['quality', 'bug', 'security', 'performance', 'maintainability'],
      required: true,
    },
    filePath: { type: String, required: true },
    startLine: { type: Number, required: true },
    endLine: { type: Number, required: true },
    description: { type: String, required: true },
    recommendation: { type: String, required: true },
    suggestedFix: { type: String, default: '' },
    citationVerified: { type: Boolean, default: false },
    verificationStatus: {
      type: String,
      enum: ['unverified_ai_finding'],
      default: 'unverified_ai_finding',
    },
  },
  { _id: true }
);

const codeReviewSchema = new mongoose.Schema(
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
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    branch: {
      type: String,
      required: true,
      trim: true,
    },
    targetPath: {
      type: String,
      default: '',
      trim: true,
    },
    focus: {
      type: String,
      default: 'general',
      trim: true,
    },
    summary: {
      type: String,
      required: true,
    },
    assumptions: {
      type: [String],
      default: [],
    },
    findings: {
      type: [findingSchema],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

codeReviewSchema.index({ workspaceId: 1, repositoryId: 1, createdAt: -1 });

export const CodeReview = mongoose.model('CodeReview', codeReviewSchema);
