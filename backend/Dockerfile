# ---- build: compile the API and the seed, generate the Prisma client ----
FROM node:22-bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npx prisma generate \
 && npx nest build -p tsconfig.build.json \
 && npx tsc prisma/seed.ts --outDir dist-seed --module commonjs --target es2022 --esModuleInterop --skipLibCheck \
 && npm prune --omit=dev

# ---- runtime: production dependencies + compiled output only ----
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/dist-seed ./dist-seed
COPY --from=build /app/prisma ./prisma
COPY --from=build /app/scripts ./scripts
COPY package.json ./
USER node
EXPOSE 4000
# Apply migrations, seed the demo accounts only if the database is empty, then start.
CMD ["sh", "-c", "npx prisma migrate deploy && node scripts/seed-if-empty.mjs && node dist/main.js"]
