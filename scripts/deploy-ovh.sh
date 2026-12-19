#!/usr/bin/env bash
# Uploads the skeleton folder to the personal site over an encrypted connection.
#
#   bash scripts/deploy-ovh.sh <local folder>
#
# Environment:
#   OVH_HOST         server name, e.g. ftp.clusterXXX.hosting.ovh.net
#   OVH_USER         FTP/SFTP login
#   LFTP_PASSWORD    its password (read by lftp from the environment, never on a command line)
#   OVH_REMOTE_DIR   destination folder, e.g. www/fotografia
#   OVH_PROTOCOL     "sftp" (default) or "ftps" (FTP with mandatory TLS). Plain FTP is refused.
#   OVH_KNOWN_HOSTS  for sftp: the server's public key line(s), as printed by ssh-keyscan
set -euo pipefail

local_dir="${1:?usage: deploy-ovh.sh <local folder>}"
protocol="${OVH_PROTOCOL:-sftp}"

die() {
  echo "deploy-ovh: $*" >&2
  exit 1
}

[ -d "$local_dir" ] || die "local folder not found: $local_dir"
[ -f "$local_dir/index.html" ] || die "$local_dir has no index.html: refusing to upload"
[ -n "${OVH_HOST:-}" ] || die "secret SFTP_HOST is missing"
[ -n "${OVH_USER:-}" ] || die "secret SFTP_USERNAME is missing"
[ -n "${LFTP_PASSWORD:-}" ] || die "secret SFTP_PASSWORD is missing"
[ -n "${OVH_REMOTE_DIR:-}" ] || die "destination folder is missing (secret SFTP_SERVER_DIR)"

# These values end up inside lftp commands: accept plain names only.
[[ "$OVH_HOST" =~ ^[A-Za-z0-9.-]+$ ]] || die "OVH_HOST must be a bare host name"
[[ "$OVH_USER" =~ ^[A-Za-z0-9._@-]+$ ]] || die "OVH_USER contains unexpected characters"
[[ "$OVH_REMOTE_DIR" =~ ^[A-Za-z0-9._/-]+$ ]] || die "OVH_REMOTE_DIR contains unexpected characters"
[[ "$OVH_REMOTE_DIR" != *..* ]] || die "OVH_REMOTE_DIR must not contain '..'"

# The upload deletes remote files that are no longer part of the gallery. That is only
# safe inside the gallery's own folder, so the destination must be a sub-folder named
# like the local one (…/fotografia), never the web root.
remote_dir="${OVH_REMOTE_DIR%/}"
[ "$(basename "$remote_dir")" = "$(basename "$local_dir")" ] ||
  die "OVH_REMOTE_DIR must end with /$(basename "$local_dir") (got: $OVH_REMOTE_DIR)"
[[ "$remote_dir" == */* ]] || die "OVH_REMOTE_DIR must include the web root, e.g. www/$(basename "$local_dir")"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

case "$protocol" in
  sftp)
    [ -n "${OVH_KNOWN_HOSTS:-}" ] || die "secret SFTP_KNOWN_HOSTS is missing: the server key must be pinned (see docs/SETUP.md)"
    printf '%s\n' "$OVH_KNOWN_HOSTS" >"$work/known_hosts"
    # Strict host key checking against the pinned key: a server we cannot authenticate gets no password.
    settings="set sftp:connect-program \"ssh -a -x -o StrictHostKeyChecking=yes -o UserKnownHostsFile=$work/known_hosts -o GlobalKnownHostsFile=/dev/null -o PreferredAuthentications=password,keyboard-interactive\""
    url="sftp://$OVH_HOST"
    ;;
  ftps)
    # Explicit TLS is mandatory for both the control and the data channel, with certificate checks on.
    settings="set ftp:ssl-force true; set ftp:ssl-protect-data true; set ftp:ssl-protect-list true; set ssl:verify-certificate true; set ssl:check-hostname true; set ftp:passive-mode true"
    url="ftp://$OVH_HOST"
    ;;
  *)
    die "OVH_PROTOCOL must be 'sftp' or 'ftps' (unencrypted FTP is not supported on purpose)"
    ;;
esac

# Two passes: first add and update files, then remove the ones no longer used. Visitors
# never get a page that points at an asset which has already been deleted.
lftp <<LFTP
set cmd:fail-exit true
set net:max-retries 3
set net:timeout 20
set net:reconnect-interval-base 5
$settings
open --env-password -u "$OVH_USER" "$url"
mkdir -p -f "$remote_dir"
mirror --reverse --no-perms --verbose "$local_dir" "$remote_dir"
mirror --reverse --no-perms --verbose --delete "$local_dir" "$remote_dir"
bye
LFTP

echo "deploy-ovh: uploaded $local_dir to $remote_dir over $protocol"
