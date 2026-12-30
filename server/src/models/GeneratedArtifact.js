import mongoose from 'mongoose';

const generatedArtifactSchema = new mongoose.Schema(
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
    artifactType: {
      type: String,
      enum: ['documentation', 'tests'],
      required: true,
    },
    subType: {
      type: String,
      required: true,
      trim: true,
    },
    targetPath: {
      type: String,
      default: '',
      trim: true,
    },
    framework: {
      type: String,
      default: null,
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    contentMarkdown: {
      type: String,
      required: true,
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

generatedArtifactSchema.index({
  workspaceId: 1,
  repositoryId: 1,
  artifactType: 1,
  createdAt: -1,
});

export const GeneratedArtifact = mongoose.model('GeneratedArtifact', generatedArtifactSchema);
