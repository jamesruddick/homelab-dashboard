# Build stage: install production dependencies only
FROM dhi.io/node:24-debian13-dev AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev

# Runtime stage
FROM dhi.io/node:24-debian13
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/node_modules ./node_modules
COPY --chown=node:node . .
EXPOSE 8080
USER node
CMD ["node", "app.mjs"]
