import { User } from '../models/User.js';
import { AppError } from '../utils/AppError.js';
import { sanitizeUser } from './auth.service.js';

export async function getUserProfile(userId) {
  const user = await User.findById(userId);
  if (!user) {
    throw new AppError('User not found', 404, 'USER_NOT_FOUND');
  }
  return sanitizeUser(user);
}

export async function updateUserProfile(userId, updates) {
  const allowedUpdates = {};
  if (updates.name !== undefined) allowedUpdates.name = updates.name.trim();
  if (updates.bio !== undefined) allowedUpdates.bio = updates.bio.trim();
  if (updates.avatarUrl !== undefined) allowedUpdates.avatarUrl = updates.avatarUrl.trim();

  const user = await User.findByIdAndUpdate(
    userId,
    { $set: allowedUpdates },
    { new: true, runValidators: true }
  );

  if (!user) {
    throw new AppError('User not found', 404, 'USER_NOT_FOUND');
  }

  return sanitizeUser(user);
}
