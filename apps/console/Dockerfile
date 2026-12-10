# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: 2026 VKU.VIC
FROM node:22-bookworm-slim AS build
WORKDIR /workspace
COPY package.json package-lock.json ./
COPY apps/console/package.json apps/console/
RUN npm ci --workspace=@synapsedx/console --ignore-scripts
COPY apps/console apps/console/
COPY infra/platform/synapsedx.json /workspace/infra/platform/
COPY apps/capabilities-service/src/hpdi-method.ts \
     apps/capabilities-service/src/dss-source-catalog.ts \
     apps/capabilities-service/src/para-assistant-contract.ts \
     apps/capabilities-service/src/para-layout.ts /workspace/apps/capabilities-service/src/
RUN npm run build --workspace=@synapsedx/console

FROM nginx:1.27-alpine
COPY apps/console/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /workspace/apps/console/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q -O - http://127.0.0.1/ >/dev/null || exit 1
