# Image for L4 benchmark runs (spec §10.5): Claude Code plus the toolchains the v1 categories' sample repos need.
# Runs as the invoking user's uid with the workspace mounted; network goes only through the egress proxy.
#   docker build -f docker/bench.Dockerfile --build-arg CLAUDE_CODE_VERSION=<version> -t skill-lab-bench .
FROM node:22-bookworm-slim
ARG CLAUDE_CODE_VERSION
RUN test -n "$CLAUDE_CODE_VERSION" \
  && apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl git python3 openjdk-17-jdk-headless \
  && rm -rf /var/lib/apt/lists/* \
  && npm install -g "@anthropic-ai/claude-code@${CLAUDE_CODE_VERSION}" \
  && npm cache clean --force
ENV DISABLE_AUTOUPDATER=1
