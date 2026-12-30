import mongoose from 'mongoose';

const codeChunkSchema = new mongoose.Schema(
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
    repoFileId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'RepoFile',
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
    language: {
      type: String,
      required: true,
    },
    chunkIndex: {
      type: Number,
      required: true,
      min: 0,
    },
    startLine: {
      type: Number,
      required: true,
      min: 1,
    },
    endLine: {
      type: Number,
      required: true,
      min: 1,
    },
    symbolName: {
      type: String,
      default: null,
    },
    symbolType: {
      type: String,
      default: 'block',
    },
    imports: {
      type: [String],
      default: [],
    },
    content: {
      type: String,
      required: true,
    },
    contentHash: {
      type: String,
      required: true,
    },
    tokenEstimate: {
      type: Number,
      default: 0,
    },
    embedding: {
      type: [Number],
      required: true,
    },
  },
  {
    timestamps: true,
  }
);

// Prevent duplicate chunks for the same file position
codeChunkSchema.index(
  { repositoryId: 1, branch: 1, filePath: 1, chunkIndex: 1 },
  { unique: true }
);
codeChunkSchema.index({ workspaceId: 1, repositoryId: 1, branch: 1 });
codeChunkSchema.index({ repoFileId: 1 });
codeChunkSchema.index({ repositoryId: 1, contentHash: 1 });

export const CodeChunk = mongoose.model('CodeChunk', codeChunkSchema);
