# ---------- Stage 1: build ----------
FROM node:20-alpine AS builder
WORKDIR /app

# Copy only package manifests first so `npm ci` is cached when code changes
COPY package*.json ./
COPY shared/package*.json ./shared/
COPY server/package*.json ./server/
COPY client/package*.json ./client/

# Install all deps (incl. dev deps needed to compile). Skip husky's prepare script.
RUN npm ci --ignore-scripts

# Copy source and compile
COPY shared ./shared
COPY server ./server
RUN npm run build -w shared && npm run build -w server

# ---------- Stage 2: runtime ----------
FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY package*.json ./
COPY shared/package*.json ./shared/
COPY server/package*.json ./server/
COPY client/package*.json ./client/

# Production deps for server + shared only
RUN npm ci --omit=dev --ignore-scripts -w server -w shared --include-workspace-root=false \
    && npm cache clean --force

COPY --from=builder /app/shared/dist ./shared/dist
COPY --from=builder /app/server/dist ./server/dist

USER node
EXPOSE 5000
CMD ["node", "server/dist/main.js"]
