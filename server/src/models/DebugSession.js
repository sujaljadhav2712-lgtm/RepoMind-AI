import mongoose from 'mongoose';

const parsedFrameSchema = new mongoose.Schema(
  {
    functionName: { type: String, default: null },
    filePath: { type: String, required: true },
    line: { type: Number, required: true },
    column: { type: Number, default: null },
  },
  { _id: false }
);

const suggestedFixSchema = new mongoose.Schema(
  {
    filePath: { type: String, required: true },
    startLine: { type: Number, required: true },
    endLine: { type: Number, required: true },
    explanation: { type: String, required: true },
    code: { type: String, default: '' },
    verified: { type: Boolean, default: false },
  },
  { _id: false }
);

const debugSessionSchema = new mongoose.Schema(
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
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    branch: {
      type: String,
      required: true,
      trim: true,
    },
    errorInput: {
      type: String,
      required: true,
    },
    parsedFrames: {
      type: [parsedFrameSchema],
      default: [],
    },
    explanation: {
      type: String,
      required: true,
    },
    rootCauseHypotheses: {
      type: [String],
      default: [],
    },
    debuggingSteps: {
      type: [String],
      default: [],
    },
    suggestedFixes: {
      type: [suggestedFixSchema],
      default: [],
    },
    assumptions: {
      type: [String],
      default: [],
    },
    citations: {
      type: [
        {
          filePath: { type: String, required: true },
          startLine: { type: Number, required: true },
          endLine: { type: Number, required: true },
          symbolName: { type: String, default: null },
          verified: { type: Boolean, default: false },
        },
      ],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

debugSessionSchema.index({ workspaceId: 1, repositoryId: 1, createdAt: -1 });

export const DebugSession = mongoose.model('DebugSession', debugSessionSchema);
