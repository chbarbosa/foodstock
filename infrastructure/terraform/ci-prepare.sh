#!/usr/bin/env bash
set -euo pipefail

# Downloads are deliberately separate from the network-disabled validation.
root="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf -- "$tmp"' EXIT
export GNUPGHOME="$tmp/gnupg"
mkdir -m 700 "$GNUPGHOME"
cd "$tmp"

curl --fail --silent --show-error --location --proto '=https' --tlsv1.2 -o key.asc https://www.hashicorp.com/.well-known/pgp-key.txt
gpg --batch --with-colons --import-options show-only --import key.asc > key-info
test "$(awk -F: '$1 == "pub" { n++ } END { print n+0 }' key-info)" = 1
fingerprint="$(awk -F: '$1 == "fpr" { print $10; exit }' key-info)"
test "$fingerprint" = C874011F0AB405110D02105534365D9472D7468F
gpg --batch --import key.asc

fetch_release() {
  local product="$1" version="$2" file="$3" expected="$4"
  local base="https://releases.hashicorp.com/$product/$version" manifest="${product}_${version}_SHA256SUMS"
  curl --fail --silent --show-error --location --proto '=https' --tlsv1.2 -O "$base/$manifest"
  curl --fail --silent --show-error --location --proto '=https' --tlsv1.2 -O "$base/$manifest.72D7468F.sig"
  gpg --batch --status-file signature-status --verify "$manifest.72D7468F.sig" "$manifest"
  grep -Eq '^\[GNUPG:\] VALIDSIG 374EC75B485913604A831CC7C820C6D5CD27AB87 .* C874011F0AB405110D02105534365D9472D7468F$' signature-status
  curl --fail --silent --show-error --location --proto '=https' --tlsv1.2 -O "$base/$file"
  # Match both the signed manifest and the reviewed hash, not a mutable manifest alone.
  test "$(awk -v file="$file" '$2 == file { print $1 }' "$manifest")" = "$expected"
  printf '%s  %s\n' "$expected" "$file" | sha256sum --check --status
}

fetch_release terraform 1.16.2 terraform_1.16.2_linux_amd64.zip 0d17011f0c4664539b164b044903d04e296c86c13cb9f28040076c65cfb3985a
fetch_release terraform-provider-aws 6.70.0 terraform-provider-aws_6.70.0_linux_amd64.zip 58acc041b080778ded75320e241ebcf6cf2ed145bede644b86a4784ce46086c6

image='hashicorp/terraform:1.16.2@sha256:199904af90964ff5e06fb11ac391173211e53144f6da574afb8d4e255c5fd78a'
docker pull --platform linux/amd64 "$image"
unzip -q terraform_1.16.2_linux_amd64.zip terraform -d official
docker run --rm --pull never --network none --read-only --entrypoint /bin/cat "$image" /bin/terraform > image-terraform
cmp official/terraform image-terraform

mirror="$root/.tooling/provider-mirror/registry.terraform.io/hashicorp/aws"
mkdir -p "$mirror"
cp terraform-provider-aws_6.70.0_linux_amd64.zip "$mirror/"
printf 'Verified Terraform archive, image binary, provider archive, signed manifests and linux/amd64 image digest.\n'
