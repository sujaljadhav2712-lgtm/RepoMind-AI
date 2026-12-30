import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { createRedisClient, getRedisClient } from '../config/redis.js';
import { ACCESS_COOKIE_NAME } from '../middlewares/auth.js';
import { WorkspaceMember } from '../models/WorkspaceMember.js';

const EVENTS_CHANNEL = 'repomind:events';

function parseCookieHeader(cookieHeader = '') {
  const cookies = {};
  for (const part of String(cookieHeader || '').split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    if (key) cookies[key] = val;
  }
  return cookies;
}

export async function publishWorkspaceEvent(workspaceId, eventName, payload = {}) {
  const redis = getRedisClient();
  if (!redis || redis.status !== 'ready') {
    return;
  }

  try {
    await redis.publish(
      EVENTS_CHANNEL,
      JSON.stringify({
        workspaceId: workspaceId.toString(),
        eventName,
        payload,
      })
    );
  } catch (error) {
    logger.warn('Failed to publish workspace event to Redis', {
      eventName,
      error: error.message,
    });
  }
}

export async function publishUserEvent(userId, eventName, payload = {}) {
  const redis = getRedisClient();
  if (!redis || redis.status !== 'ready') {
    return;
  }

  try {
    await redis.publish(
      EVENTS_CHANNEL,
      JSON.stringify({
        targetRoom: `user:${userId.toString()}`,
        eventName,
        payload,
      })
    );
  } catch (error) {
    logger.warn('Failed to publish user event to Redis', {
      eventName,
      error: error.message,
    });
  }
}

export async function attachSocketServer(io) {
  io.use((socket, next) => {
    try {
      const cookies = parseCookieHeader(socket.handshake?.headers?.cookie);
      const token = cookies[ACCESS_COOKIE_NAME] || socket.handshake?.auth?.token;
      if (!token) {
        return next(new Error('Unauthorized socket connection'));
      }
      const payload = jwt.verify(token, env.auth.jwtAccessSecret);
      if (payload?.type !== 'access' || !payload?.sub) {
        return next(new Error('Invalid socket token'));
      }
      socket.userId = payload.sub;
      return next();
    } catch {
      return next(new Error('Invalid or expired socket token'));
    }
  });

  io.on('connection', (socket) => {
    logger.info('Socket.IO client connected', { socketId: socket.id, userId: socket.userId });
    socket.join(`user:${socket.userId}`);

    socket.on('workspace:join', async (workspaceId) => {
      if (!mongoose.isValidObjectId(workspaceId)) {
        return;
      }
      const membership = await WorkspaceMember.findOne({
        workspaceId,
        userId: socket.userId,
      }).lean();

      if (membership) {
        socket.join(`workspace:${workspaceId}`);
      }
    });

    socket.on('workspace:leave', (workspaceId) => {
      if (workspaceId) {
        socket.leave(`workspace:${workspaceId}`);
      }
    });

    socket.on('disconnect', (reason) => {
      logger.info('Socket.IO client disconnected', { socketId: socket.id, reason });
    });
  });

  let subscriber = null;
  if (env.redisUrl) {
    try {
      subscriber = createRedisClient(env.redisUrl);
      await subscriber.connect();
      await subscriber.subscribe(EVENTS_CHANNEL);
      subscriber.on('message', (channel, rawMessage) => {
        if (channel !== EVENTS_CHANNEL) return;
        try {
          const { workspaceId, targetRoom, eventName, payload } = JSON.parse(rawMessage);
          const room = targetRoom || (workspaceId ? `workspace:${workspaceId}` : null);
          if (room && eventName) {
            io.to(room).emit(eventName, payload);
          }
        } catch (err) {
          logger.warn('Malformed Redis event payload', { error: err.message });
        }
      });
    } catch (error) {
      logger.warn('Socket.IO Redis subscriber disabled', { error: error.message });
      if (subscriber) {
        subscriber.disconnect();
        subscriber = null;
      }
    }
  }

  return async function closeSocketBridge() {
    if (subscriber) {
      try {
        await subscriber.unsubscribe(EVENTS_CHANNEL);
        await subscriber.quit();
      } catch {
        subscriber.disconnect();
      }
    }
  };
}
