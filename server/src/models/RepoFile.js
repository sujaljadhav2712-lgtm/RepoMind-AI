import mongoose from 'mongoose';

const symbolSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    type: { type: String, required: true },
    startLine: { type: Number, required: true },
    endLine: { type: Number, required: true },
  },
  { _id: false }
);

const repoFileSchema = new mongoose.Schema(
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
    filePath: {
      type: String,
      required: true,
      trim: true,
    },
    blobSha: {
      type: String,
      required: true,
    },
    language: {
      type: String,
      required: true,
    },
    sizeBytes: {
      type: Number,
      default: 0,
    },
    lineCount: {
      type: Number,
      default: 0,
    },
    imports: {
      type: [String],
      default: [],
    },
    exports: {
      type: [String],
      default: [],
    },
    symbols: {
      type: [symbolSchema],
      default: [],
    },
    contentHash: {
      type: String,
      required: true,
    },
    lastIndexedAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: true,
  }
);

repoFileSchema.index({ repositoryId: 1, branch: 1, filePath: 1 }, { unique: true });
repoFileSchema.index({ workspaceId: 1, repositoryId: 1, branch: 1 });

export const RepoFile = mongoose.model('RepoFile', repoFileSchema);
