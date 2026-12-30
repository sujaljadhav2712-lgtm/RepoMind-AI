import { getUserProfile, updateUserProfile } from '../services/user.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const getMe = asyncHandler(async (req, res) => {
  const user = await getUserProfile(req.user.id);
  res.status(200).json({ success: true, data: { user } });
});

export const updateMe = asyncHandler(async (req, res) => {
  const user = await updateUserProfile(req.user.id, req.body);
  res.status(200).json({ success: true, data: { user } });
});
