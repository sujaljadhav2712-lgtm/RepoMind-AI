import mongoose from 'mongoose';

const notificationSchema = new mongoose.Schema(
  {
    workspaceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Workspace',
      required: true,
    },
    recipientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    actorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    actorName: { type: String, default: 'System' },
    repositoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Repository',
      default: null,
    },
    type: {
      type: String,
      enum: [
        'pr_review_completed',
        'pr_review_failed',
        'pr_published',
        'comment_added',
        'mention',
        'finding_resolved',
      ],
      required: true,
    },
    title: { type: String, required: true, maxlength: 180 },
    message: { type: String, required: true, maxlength: 600 },
    linkPath: { type: String, default: null },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
    read: { type: Boolean, default: false },
    readAt: { type: Date, default: null },
  },
  { timestamps: true }
);

notificationSchema.index({ recipientId: 1, read: 1, createdAt: -1 });
notificationSchema.index({ workspaceId: 1, recipientId: 1, createdAt: -1 });

export const Notification = mongoose.model('Notification', notificationSchema);
