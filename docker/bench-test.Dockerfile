# CI only: the benchmark sandbox with a stand-in for claude, to test containers, checks and the egress proxy
# without calling the model. See fixtures/bench/.
FROM node:22-alpine
RUN apk add --no-cache curl git
COPY fixtures/bench/fake-claude.mjs /usr/local/bin/claude
RUN chmod 755 /usr/local/bin/claude
