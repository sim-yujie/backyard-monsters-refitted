# ===============================
# Base image
# ===============================
FROM oven/bun:1.4.4
WORKDIR /app

# Copy package definitions and install all deps
# (devDependencies needed for mikro-orm CLI)
COPY package.json bun.lock ./
RUN bun install

# Copy source and static files
COPY src ./src
COPY public ./public
# The web page's own pictures (web/public), which release.sh copies here on the
# live server before the build (src/utils/pagePictures.ts); in git only a .gitkeep.
COPY page-pictures ./page-pictures

EXPOSE 3001

CMD ["bun", "src/server.ts"]
