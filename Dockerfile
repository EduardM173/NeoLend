FROM node:24.12.0-bookworm-slim AS runtime
WORKDIR /app
RUN chown node:node /app && install -d -o node -g node /state /access /states/credit /states/scoring /states/portfolio /states/education
USER node

FROM runtime AS edge
COPY --chown=node:node frontend ./frontend
COPY --chown=node:node gateway ./gateway

FROM runtime AS service
COPY --chown=node:node package.json pnpm-lock.yaml ./
RUN npx --yes pnpm@11.25.0 install --frozen-lockfile --ignore-scripts --prod && npm cache clean --force
COPY --chown=node:node services ./services
COPY --chown=node:node shared ./shared
COPY --chown=node:node storage ./storage
COPY --chown=node:node frontend/public ./frontend/public
