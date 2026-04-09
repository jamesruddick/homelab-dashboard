FROM node:25-slim
WORKDIR /home/node/app
COPY --chown=node:node package*.json ./
RUN npm i --omit=dev
COPY --chown=node:node . .
USER node
CMD ["node", "app.mjs"]
