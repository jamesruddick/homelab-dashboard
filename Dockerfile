FROM dhi.io/node:24-debian13-dev AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
FROM dhi.io/node:24-debian13
WORKDIR /app
COPY --from=builder /app/node_modules ./node_modules
COPY . .
EXPOSE 8080
USER node
CMD ["node", "app.mjs"]
