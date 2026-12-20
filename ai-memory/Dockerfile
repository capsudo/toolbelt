# use the specified Node.js base from Docker Hub.
FROM node:24-bookworm-slim@sha256:01d566e8d94d8c619591d78652babfccd3c6992a3dffa9ed5ab39e11cf6c70e9

# install runtime tools only; application binaries are downloaded and verified rather than compiled.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl git openssh-client gh tini util-linux procps patch xz-utils \
 && rm -rf /var/lib/apt/lists/*

# select application versions and verify the downloaded release archives against their SHA-256 checksums.
ARG MEMORY_VERSION=3.4.5
ARG MEMORY_SHA256=43af583f2c1c22949cecc89ad99027a076bd2510d7ba3dabff04e735e03eab76
ARG TAILSCALE_VERSION=1.104.6
ARG TAILSCALE_SHA256=82a85429f733e52fd1a95dedb2c8dd8cd46d6603504e566a56b1779c9a7a4809
ARG NIX_VERSION=2.36.0
ARG NIX_SHA256=c4d1aed088f62aa729823cffa3269e880de6ce6102fecb8909f2821eedb2f2eb
ARG HOME_MANAGER_REF=release-26.11

# install ai-memory without compiling application source; the agent binaries are installed by Home Manager.
RUN mkdir -p /opt/ai-memory \
 && curl --fail --location --retry 2 "https://github.com/akitaonrails/ai-memory/releases/download/v${MEMORY_VERSION}/ai-memory-linux-x86_64.tar.gz" -o /tmp/ai-memory.tar.gz \
 && echo "${MEMORY_SHA256}  /tmp/ai-memory.tar.gz" | sha256sum --check --strict \
 && tar -xzf /tmp/ai-memory.tar.gz -C /opt/ai-memory \
 && memory_binary="$(find /opt/ai-memory -type f -name ai-memory | head -n 1)" \
 && test -n "$memory_binary" \
 && chmod 0755 "$memory_binary" \
 && ln -s "$memory_binary" /usr/local/bin/ai-memory \
 && rm /tmp/ai-memory.tar.gz \
 && ai-memory --version \
 && gh --version

# install specified userspace networking binaries without adding a privileged container or a second app.
RUN mkdir -p /opt/tailscale \
 && curl --fail --location --retry 2 "https://pkgs.tailscale.com/stable/tailscale_${TAILSCALE_VERSION}_amd64.tgz" -o /tmp/tailscale.tgz \
 && echo "${TAILSCALE_SHA256}  /tmp/tailscale.tgz" | sha256sum --check --strict \
 && tar -xzf /tmp/tailscale.tgz --strip-components=1 -C /opt/tailscale \
 && ln -s /opt/tailscale/tailscale /usr/local/bin/tailscale \
 && ln -s /opt/tailscale/tailscaled /usr/local/bin/tailscaled \
 && rm /tmp/tailscale.tgz \
 && tailscale version

# install single-user nix CLI and home-manager CLI for UID 1000 under /nix so they remain available when /data is mounted.
RUN usermod -d /data/home node \
 && install -d -m 0755 -o 1000 -g 1000 /nix /etc/nix /tmp/nix-unpack /tmp/nix-install-home \
 && install -d -m 0700 -o 1000 -g 1000 /nix/build-tmp \
 && chmod g-s /nix/build-tmp \
 && printf '%s\n' \
    'experimental-features = nix-command flakes' \
    'sandbox = false' \
    'build-users-group =' \
    'build-dir = /nix/build-tmp' > /etc/nix/nix.conf \
 && curl --fail --location --retry 2 "https://releases.nixos.org/nix/nix-${NIX_VERSION}/nix-${NIX_VERSION}-x86_64-linux.tar.xz" -o /tmp/nix.tar.xz \
 && echo "${NIX_SHA256}  /tmp/nix.tar.xz" | sha256sum --check --strict \
 && tar -xJf /tmp/nix.tar.xz -C /tmp/nix-unpack \
 && install_script="$(find /tmp/nix-unpack -maxdepth 2 -type f -name install | head -n 1)" \
 && test -n "$install_script" \
 && setpriv --reuid=1000 --regid=1000 --init-groups env HOME=/tmp/nix-install-home USER=node NIX_SSL_CERT_FILE=/etc/ssl/certs/ca-certificates.crt "$install_script" --no-daemon --no-channel-add --no-modify-profile \
 && nix_profile_target="$(readlink -f /tmp/nix-install-home/.nix-profile)" \
 && test -x "$nix_profile_target/bin/nix" \
 && install -d -m 0755 -o 1000 -g 1000 /nix/var/nix/profiles /nix/var/nix/gcroots \
 && ln -sfn "$nix_profile_target" /nix/var/nix/profiles/default \
 && ln -sfn /nix/var/nix/profiles/default /nix/var/nix/gcroots/default-profile \
 && setpriv --reuid=1000 --regid=1000 --init-groups env HOME=/tmp/nix-install-home USER=node NIX_SSL_CERT_FILE=/etc/ssl/certs/ca-certificates.crt PATH="/nix/var/nix/profiles/default/bin:${PATH}" /nix/var/nix/profiles/default/bin/nix profile add --profile /nix/var/nix/profiles/home-manager-cli "github:nix-community/home-manager/${HOME_MANAGER_REF}#home-manager" \
 && rm -rf /tmp/nix.tar.xz /tmp/nix-unpack /tmp/nix-install-home \
 && setpriv --reuid=1000 --regid=1000 --init-groups /nix/var/nix/profiles/default/bin/nix --version \
 && setpriv --reuid=1000 --regid=1000 --init-groups env PATH="/nix/var/nix/profiles/default/bin:${PATH}" /nix/var/nix/profiles/home-manager-cli/bin/home-manager --version

# store application state on the persistent volume.
# leave embeddings disabled to avoid downloading a model.
ENV HOME=/data/home \
    PI_CODING_AGENT_DIR=/data/pi \
    AI_MEMORY_DATA_DIR=/data/ai-memory \
    AI_MEMORY_LLM_REASONING_EFFORT=high \
    AI_MEMORY_CONSOLIDATE_ON_SESSION_END=true \
    AI_MEMORY_LLM__CONSOLIDATION__PROVIDER=openai-oauth \
    AI_MEMORY_LLM__CONSOLIDATION__MODEL=gpt-6.3-astra \
    AI_MEMORY_AUTO_IMPROVE__REQUIRE_APPROVAL=true \
    AI_MEMORY_AUTO_IMPROVE__SCHEDULER__ENABLED=true \
    AI_MEMORY_LLM__AUTO_IMPROVE__PROVIDER=openai-oauth \
    AI_MEMORY_LLM__AUTO_IMPROVE__MODEL=gpt-6.3-astra \
    AI_MEMORY_PROFILE__ENABLED=true \
    AI_MEMORY_PROFILE__SHARE=user \
    AI_MEMORY_PROFILE__MIN_PROJECTS=2 \
    AI_MEMORY_PROFILE__INJECT_ON_SESSION_START=true \
    AI_MEMORY_PROFILE__LLM=true \
    AI_MEMORY_LLM__PROFILE__PROVIDER=openai-oauth \
    AI_MEMORY_LLM__PROFILE__MODEL=gpt-6.3-astra \
    AI_MEMORY_DECAY__OBSERVATION_RETENTION_DAYS=60 \
    AI_MEMORY_DECAY__LEDGER_RETENTION_MONTHS=3 \
    AI_MEMORY_EMBEDDING_PROVIDER=none \
    AI_MEMORY_IN_CONTAINER=1 \
    T3CODE_HOME=/data/t3 \
    NODE_NO_WARNINGS=1 \
    USER=node \
    NIX_SSL_CERT_FILE=/etc/ssl/certs/ca-certificates.crt \
    PATH=/data/home/.local/state/nix/profiles/home-manager/home-path/bin:/data/home/.nix-profile/bin:/nix/var/nix/profiles/home-manager-cli/bin:/nix/var/nix/profiles/default/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

# copy the supervisor and entrypoint into the container.
WORKDIR /opt/worker
COPY runtime.mjs t3-settings.mjs tailscale.mjs state-owner.mjs entrypoint.sh start-services.sh ./

# include the Home Manager flake for startup seeding into /data/home/.config/home-manager.
COPY hm/flake.nix hm/flake.nix

# include the one-time native sign-in helper without running it during the build.
COPY scripts/setup-t3-connect.sh scripts/setup-t3-connect.sh

# include the non-interactive maintenance request; it stops writers before a provider update can terminate their container.
COPY scripts/request-maintenance.mjs scripts/request-maintenance.mjs

# include the optional provider check without selecting it for other providers.
COPY hostvim/check-volume.sh hostvim/check-volume.sh

# make scripts executable
RUN chmod 0755 /opt/worker/entrypoint.sh /opt/worker/start-services.sh /opt/worker/hostvim/check-volume.sh

# expose the health check and t3 proxy, not the internal application listeners.
EXPOSE 8080

# forward termination signals to the application process group and wait for shutdown.
ENTRYPOINT ["/usr/bin/tini", "-g", "--", "/opt/worker/entrypoint.sh"]
