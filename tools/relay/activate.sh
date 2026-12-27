#!/bin/sh
# Run on the test host over SSH. Standard input is the release archive on deploy.
set -eu
umask 077
install -d -m 0700 /opt/kettu-relay-test
cd /opt/kettu-relay-test
exec 9>.deploy.lock
flock -x 9
mkdir -p releases
install -d -m 0700 -o 65532 -g 65532 data

if [ "$1" = deploy ]; then
  next=$(mktemp -d releases/build-XXXXXXXX)
  tar -xzp --no-same-owner -f - -C "$next"
  (cd "$next" && sha256sum -c SHA256SUMS)
  chmod 755 "$next/app" "$next/app/kettu-relay"
  mkdir "$next/src"
  tar -xf "$next/source.tar" --no-same-owner -C "$next/src"
  docker compose -f "$next/compose.yaml" config -q
  # Keep the first, pre-source deployment as a rollback target during migration.
  if [ -d app ] && [ ! -L current ]; then
    mkdir -p releases/original
    cp -a app compose.yaml releases/original/
    ln -s releases/original current
  fi
else
  next=$(readlink previous)
  test -f "$next/compose.yaml"
fi

activate() {
  ln -sfn "$1" current.new || return 1
  mv -Tf current.new current || return 1
  cp current/compose.yaml compose.yaml.new || return 1
  mv -f compose.yaml.new compose.yaml || return 1
  if [ ! -s relay-link.txt ]; then
    docker compose run --rm -T relay link > relay-link.new || return 1
    mv relay-link.new relay-link.txt || return 1
  fi
  docker compose up -d --force-recreate relay || return 1
  curl --noproxy '*' --silent --show-error --fail --max-time 5 --retry 5 --retry-connrefused \
    --cacert data/tls/ip-cert.pem https://192.168.1.19:4393/v1 > status.json || return 1
  grep -q '"relay":"kettu"' status.json || return 1
  if [ -f current/REVISION ]; then
    version=$(sed -n '2p' current/REVISION)
    grep -Fq "\"version\":\"$version\"" status.json || return 1
  fi
  cat status.json
}

old=$(readlink current || true)
if activate "$next"; then
  if [ -n "$old" ]; then ln -sfn "$old" previous; fi
else
  if [ -n "$old" ]; then activate "$old"; fi
  exit 1
fi
