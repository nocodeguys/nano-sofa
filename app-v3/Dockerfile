# The new Nano Sofa app: one image, two roles (APP_ROLE=web or APP_ROLE=worker).
#
# Build it from the root of the repository, because it also needs the picture
# engine of the old app:   docker build -f app-v3/Dockerfile -t nano-sofa-v3 .
# What may enter the build: app-v3/Dockerfile.dockerignore. How to deploy: DEPLOY.md.

# ---- the pages ---------------------------------------------------------------
FROM node:22-slim AS pages
WORKDIR /srv/app-v3/frontend
COPY app-v3/frontend/package.json app-v3/frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY app-v3/frontend/ ./
# Only the build: types and tests are checked by app-v3/check, with files that are not here.
RUN npx vite build

# ---- the server --------------------------------------------------------------
FROM python:3.12-slim
# curl: for Coolify's own health check, in case somebody switches it on.
RUN apt-get update && apt-get install -y --no-install-recommends curl && rm -rf /var/lib/apt/lists/*
RUN groupadd --gid 1001 nano && useradd --uid 1001 --gid nano --create-home nano

WORKDIR /srv
COPY app-v2/requirements.txt app-v2/
COPY app-v3/backend/requirements.txt app-v3/backend/
RUN pip install --no-cache-dir --disable-pip-version-check --root-user-action=ignore -r app-v3/backend/requirements.txt

# The picture engine: only what the new app uses of the old one.
COPY app/__init__.py app/
COPY app/core/ app/core/
COPY prompts/ prompts/
COPY app-v2/catalog.json app-v2/models.json app-v2/
COPY app-v2/studio/ app-v2/studio/
COPY app-v2/material-references/ app-v2/material-references/
COPY app-v2/scene-references/ app-v2/scene-references/
COPY app-v2/meli/ app-v2/meli/
COPY app-v3/backend/ app-v3/backend/
COPY --from=pages /srv/app-v3/frontend/dist/ app-v3/frontend/dist/
# The engine makes this folder when it is loaded, although it writes to /data.
RUN python -m compileall -q app app-v2/studio app-v3/backend && mkdir -p app/outputs && chown nano:nano app/outputs

# Coolify tells the running container its commit (SOURCE_COMMIT); CI gives BUILD_SHA.
ARG BUILD_SHA=""
# MALLOC_…: give the memory of big pictures back to the system at once. Ten 4K photos,
# five at a time, needed 4.2 GB without it and 2.5 GB with it, and 2.7 / 0.2 GB stayed
# in use afterwards (measured with fake AI and 24-megapixel originals).
ENV BUILD_SHA=${BUILD_SHA} \
    APP_USER=nano \
    DATA_DIR=/data \
    MALLOC_ARENA_MAX=2 \
    MALLOC_MMAP_THRESHOLD_=1000000 \
    MALLOC_TRIM_THRESHOLD_=1000000 \
    PORT=8000 \
    PYTHONPATH=/srv/app-v3/backend \
    PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1

# No USER line on purpose: Coolify makes the shared folder as root. Every command
# starts as root, hands the folder to the user `nano` and becomes that user
# before it does anything else (nano/as_user.py). No VOLUME line either: without a
# mounted folder the app refuses to start instead of losing photos (nano/start.py).
WORKDIR /srv/app-v3/backend
EXPOSE 8000
# The worker lets running renders and films finish: allow it 660 seconds to stop.
STOPSIGNAL SIGTERM
HEALTHCHECK --interval=30s --timeout=15s --start-period=120s --retries=4 CMD ["python", "-m", "nano.start", "--check"]
CMD ["python", "-m", "nano.start"]
