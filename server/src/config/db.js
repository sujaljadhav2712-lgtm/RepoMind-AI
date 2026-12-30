import mongoose from 'mongoose';
import { env } from './env.js';
import { logger } from './logger.js';

let lastConnectionError = null;

/**
 * Connects Mongoose to MongoDB Atlas.
 * Returns true if connected, false if unconfigured or connection failed in non-strict boot.
 */
export async function connectDatabase(uri = env.mongodbUri) {
  if (!uri) {
    lastConnectionError = 'MONGODB_URI is not configured';
    logger.warn('MongoDB connection skipped: MONGODB_URI is not configured');
    return false;
  }

  try {
    await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 45000,
      maxPoolSize: 10,
    });
    lastConnectionError = null;
    logger.info('Connected to MongoDB Atlas', {
      database: mongoose.connection.name,
    });
    return true;
  } catch (error) {
    lastConnectionError = error.message;
    logger.error('MongoDB Atlas connection failed', { error: error.message });
    return false;
  }
}

export async function disconnectDatabase() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    logger.info('Disconnected from MongoDB Atlas');
  }
}

/**
 * Verifies live MongoDB Atlas readiness with an admin ping.
 */
export async function getMongoReadiness() {
  if (!env.mongodbUri) {
    return {
      status: 'unconfigured',
      configured: false,
      latencyMs: null,
      detail: 'MONGODB_URI is not set',
    };
  }

  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
    return {
      status: 'disconnected',
      configured: true,
      latencyMs: null,
      detail: lastConnectionError || 'MongoDB client is not connected',
    };
  }

  const startedAt = Date.now();
  try {
    await Promise.race([
      mongoose.connection.db.admin().ping(),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('MongoDB ping timeout')), 3000)
      ),
    ]);
    return {
      status: 'connected',
      configured: true,
      latencyMs: Date.now() - startedAt,
      database: mongoose.connection.name,
    };
  } catch (error) {
    return {
      status: 'error',
      configured: true,
      latencyMs: Date.now() - startedAt,
      detail: error.message,
    };
  }
}
