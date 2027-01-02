# The trip recorder's receiver (server/README.md), and from the same image the camera builder (server/cams/main.js),
# the Telegram bridge (server/tg/main.js) and BMW CarData's helper (server/cardata/main.js): compose.yaml runs the four, each
# helper with its own command. Build from the repo root, which compose.yaml does:
#   docker compose -f server/compose.yaml up -d --build
# Only what runs is copied (server/receiver.js, server/lib/, server/cams/, server/tg/, server/cardata/, shared/rec_format.js,
# the segment format the car itself runs, shared/runs.js, the car's run timer that the trip reports search old apps' rows
# with, shared/cams_pack.js, the camera pack format the car will read, shared/faults_pack.js, the form of the private pack
# of fault texts, and shared/dash/, the checker of the owner's own dashboards, the file the car itself runs), never the whole
# server/ folder: whichever builder runs, the image never holds .env, data/, bmw-keys/ or the docs. The context is cut down to the same ten, and to what the
# web page is built from, by server/Dockerfile.dockerignore (BuildKit) and by the repo root's .dockerignore (the classic
# builder: DOCKER_BUILDKIT=0, docker-compose v1, a Docker without buildx, which reads only that one).
# NODE_IMAGE: node:24-alpine on the server; a local build with what is already pulled, e.g.
#   docker build --pull=false --build-arg NODE_IMAGE=node:22-bookworm-slim -f server/Dockerfile .
ARG NODE_IMAGE=node:24-alpine

# The owner's web page (server/web: React, Tailwind, shadcn/ui), built here: only its dist/ goes into the image. The folders lie
# as in the repo, for the page's live picture of the dashboards runs the car's own drawing code from beside it (server/web/vite-car.js).
FROM ${NODE_IMAGE} AS web
WORKDIR /src/server/web
COPY server/web/package.json server/web/package-lock.json ./
RUN npm ci --no-audit --no-fund --loglevel=error
COPY server/web/index.html server/web/login.html server/web/vite.config.ts server/web/vite-car.js server/web/tsconfig.json server/web/components.json ./
COPY server/web/public/ ./public/
COPY server/web/src/ ./src/
# that drawing code, its settings' defaults and its font sheets with their notice
COPY shared/ /src/shared/
COPY kit/runtime/ /src/kit/runtime/
COPY apps/cat_clusters/app.json apps/cat_clusters/NOTICE /src/apps/cat_clusters/
COPY apps/cat_clusters/panel/fonts/ /src/apps/cat_clusters/panel/fonts/
# the droplet has 2 GB and no swap, with the other containers running: keep the build's heap small
RUN NODE_OPTIONS=--max-old-space-size=512 npm run build

FROM ${NODE_IMAGE}

ENV NODE_ENV=production
WORKDIR /app
COPY --chown=root:root server/receiver.js /app/server/receiver.js
COPY --chown=root:root server/lib/ /app/server/lib/
COPY --chown=root:root server/cams/ /app/server/cams/
COPY --chown=root:root server/tg/ /app/server/tg/
COPY --chown=root:root server/cardata/ /app/server/cardata/
COPY --chown=root:root shared/rec_format.js /app/shared/rec_format.js
COPY --chown=root:root shared/runs.js /app/shared/runs.js
COPY --chown=root:root shared/cams_pack.js /app/shared/cams_pack.js
COPY --chown=root:root shared/faults_pack.js /app/shared/faults_pack.js
COPY --chown=root:root shared/dash/ /app/shared/dash/
COPY --from=web --chown=root:root /src/server/web/dist /app/server/web/dist

# the image's own "node" user (uid 1000); the data folder on the host must belong to it (README: chown -R 1000:1000 data)
USER node
EXPOSE 8080
# the receiver's; compose turns it off for cams, tg and cardata (they listen on nothing)
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
# the receiver has 256 MB (compose.yaml). Node by itself lets its heap grow to all of that before it clears up: with a full list of papers and twenty
# requests at once the kernel ended it. Measured in server/KEEP.md. The two MALLOC settings are glibc's, for an image built on Debian (NODE_IMAGE), where big
# answers leave their memory with the C library; Alpine's musl does not know them and gives back what is over 128 KB by itself
ENV MALLOC_ARENA_MAX=2 MALLOC_MMAP_THRESHOLD_=262144
CMD ["node", "--max-old-space-size=112", "--max-semi-space-size=4", "server/receiver.js"]
