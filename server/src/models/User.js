import mongoose from 'mongoose';

const encryptedTokenSchema = new mongoose.Schema(
  {
    iv: { type: String, required: true },
    content: { type: String, required: true },
    tag: { type: String, required: true },
  },
  { _id: false }
);

const githubConnectionSchema = new mongoose.Schema(
  {
    connected: { type: Boolean, default: false },
    githubId: { type: String, default: undefined },
    username: { type: String, default: undefined },
    email: { type: String, default: undefined },
    avatarUrl: { type: String, default: undefined },
    profileUrl: { type: String, default: undefined },
    scope: { type: String, default: '' },
    accessTokenEncrypted: { type: encryptedTokenSchema, select: false, default: undefined },
    connectedAt: { type: Date, default: undefined },
    tokenStatus: {
      type: String,
      enum: ['disconnected', 'active', 'invalid', 'revoked'],
      default: 'disconnected',
    },
  },
  { _id: false }
);

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 80,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    avatarUrl: {
      type: String,
      trim: true,
      default: '',
    },
    bio: {
      type: String,
      trim: true,
      maxlength: 300,
      default: '',
    },
    github: {
      type: githubConnectionSchema,
      default: () => ({ connected: false, tokenStatus: 'disconnected' }),
    },
    lastLoginAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.passwordHash;
        if (ret.github) {
          delete ret.github.accessTokenEncrypted;
        }
        return ret;
      },
    },
  }
);

userSchema.index({ 'github.githubId': 1 }, { unique: true, sparse: true });

export const User = mongoose.model('User', userSchema);
