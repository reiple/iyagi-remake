FROM node:24-alpine
WORKDIR /app
RUN mkdir /state && chown node:node /state
COPY growth.mjs chat.mjs character.mjs ./
COPY costs.mjs metrics.mjs mountain.mjs routes.mjs rest.mjs region-advisor.mjs mission.mjs trial.mjs graveyard-map.mjs nest-map.mjs nest-lap.mjs witch-map.mjs ruin-map.mjs cata1-map.mjs cata2-map.mjs targets.mjs weapon.mjs ./
USER node
CMD ["node","growth.mjs"]
