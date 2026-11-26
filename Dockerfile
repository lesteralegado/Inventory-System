FROM node:26-alpine3.24 AS dependencies
WORKDIR /app
RUN npm install --global pnpm@11.25.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/

FROM dependencies AS build
RUN pnpm install --frozen-lockfile
COPY tsconfig.base.json ./
COPY apps apps
COPY packages packages
RUN pnpm build

FROM dependencies AS production-dependencies
RUN pnpm --filter @clinic-inventory/api... install --prod --frozen-lockfile

FROM alpine:3.24 AS runtime-libraries
# Keep the Alpine package inventory for release scans and install only Node's runtime libraries.
RUN mkdir -p /runtime/etc/apk \
    && cp -r /etc/apk/repositories /etc/apk/keys /runtime/etc/apk/ \
    && apk --root /runtime --initdb --no-cache --no-scripts add \
        alpine-release ca-certificates-bundle libatomic libstdc++

FROM scratch AS runtime
COPY --from=runtime-libraries /runtime/ /
WORKDIR /app
ENV NODE_ENV=production PORT=10000
COPY --from=dependencies /usr/local/bin/node /usr/local/bin/node
COPY --from=production-dependencies /app/node_modules ./node_modules
COPY --from=production-dependencies /app/apps/api ./apps/api
COPY --from=production-dependencies /app/packages/shared ./packages/shared
COPY --from=build /app/packages/shared/dist packages/shared/dist
COPY --from=build /app/apps/api/dist apps/api/dist
COPY --from=build /app/apps/web/dist apps/web/dist
EXPOSE 10000
USER 1000:1000
ENTRYPOINT ["/usr/local/bin/node"]
CMD ["apps/api/dist/server.js"]
