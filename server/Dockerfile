FROM node:22-alpine AS base

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY src ./src

RUN chown -R node:node /app
USER node

ENV NODE_ENV=production
EXPOSE 5000

CMD ["node", "src/server.js"]
