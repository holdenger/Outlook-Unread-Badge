#!/usr/bin/env bash
set -euo pipefail
cd "$RUNNER_TEMP"
curl --proto '=https' --location --fail --silent --show-error --retry 2 --max-time 60 \
  https://cache.agilebits.com/dist/1P/op2/pkg/v2.43.0/op_linux_amd64_v2.43.0.zip -o op.zip
echo 'bf8618bc435d44f024459f31c7e6c55f7497dcc4f05caf0168c59edd1facc751  op.zip' | sha256sum --check
unzip -q op.zip op
chmod 700 op
