# syntax=docker/dockerfile:1
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY tools/gitplog-table-smoke/package.json ./package.json
COPY tools/gitplog-security-audit/package-lock.json ./package-lock.json
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY tools/gitplog-railway/check.cjs ./
RUN --network=none node check.cjs
FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/package.json /app/package-lock.json /app/build-check.json ./
# Only metadata is necessary at runtime; no executable SDK or authentication code.
COPY --from=build /app/node_modules/gitplog/package.json ./node_modules/gitplog/package.json
COPY --from=build /app/node_modules/gitplog/LICENSE ./GITPLOG-LICENSE.txt
COPY tools/gitplog-railway/server.cjs ./
USER node
EXPOSE 8080
CMD ["node","server.cjs"]
