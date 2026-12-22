# Runs code of strangers, see docs/coding-exercises.md. It refuses to start
# without the limits that docker-compose.yml gives it.
FROM node:22-bookworm-slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 \
  && rm -rf /var/lib/apt/lists/* \
  # Nothing in here has to become root.
  && find / -xdev -type f -perm /6000 -exec chmod a-s {} + \
  && mkdir -p /work /run/code-runner \
  && chown 0:1000 /run/code-runner && chmod 0750 /run/code-runner
COPY server.mjs /opt/runner/server.mjs
# Root without its powers: only two capabilities are left, for changing to
# the account of a job. Group 1000 is the app, which may open the socket.
USER 0:1000
CMD ["node", "/opt/runner/server.mjs"]
