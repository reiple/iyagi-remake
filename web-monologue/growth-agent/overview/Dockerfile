FROM node:24-alpine
WORKDIR /app
RUN mkdir -p /state/computing /state/english /state/psychology && chown -R node:node /state
# 빌드 위치는 growth-agent 폴더다.
COPY overview/package.json overview/package-lock.json ./overview/
RUN cd overview && npm ci --omit=dev --ignore-scripts
COPY targets.mjs region-advisor.mjs ./
COPY overview/server.mjs overview/collect.mjs overview/interpret.mjs ./overview/
COPY overview/public ./overview/public
USER node
CMD ["node","overview/server.mjs"]
