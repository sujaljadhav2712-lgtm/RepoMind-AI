import { asyncHandler } from '../utils/asyncHandler.js';
import { getLivenessStatus, getReadinessStatus } from '../services/health.service.js';

export const getLiveHealth = asyncHandler(async (_req, res) => {
  const data = getLivenessStatus();
  res.status(200).json({ success: true, data });
});

export function createReadinessController(deps) {
  return asyncHandler(async (_req, res) => {
    const data = await getReadinessStatus(deps);
    const statusCode = data.ready ? 200 : 503;
    res.status(statusCode).json({
      success: data.ready,
      data,
    });
  });
}

export const getReadinessHealth = createReadinessController();
