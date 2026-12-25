FROM node:24-bookworm-slim
WORKDIR /app
COPY tools/gitplog-security-audit/package-lock.json ./package-lock.json
COPY tools/gitplog-railway/server.cjs ./server.cjs
COPY tools/gitplog-railway/health-only.json ./health-only.json
ENV NODE_ENV=production
USER node
EXPOSE 8080
CMD ["node", "server.cjs"]
