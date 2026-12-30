import { Router } from 'express';
import {
  createReadinessController,
  getLiveHealth,
  getReadinessHealth,
} from '../controllers/health.controller.js';

export function createHealthRouter(deps) {
  const router = Router();
  router.get('/live', getLiveHealth);
  router.get('/', deps ? createReadinessController(deps) : getReadinessHealth);
  return router;
}

export default createHealthRouter();
