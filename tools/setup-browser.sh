#!/usr/bin/env bash
# ============================================================================
# 一键准备无头 Chrome 158 + 其缺失的系统动态库（无需 root）。
#   · 从 chrome-for-testing 拉取 Chrome for Testing 158.0.8127.107 (linux-arm64,
#     headless-shell)，解压到 ./chrome-headless-shell/。
#   · 从 Debian 源下载 Chrome 运行所需的 .so，解包到 ./sysroot/root/（仅占本地，
#     不写系统目录），供 tests/chrome.mjs 通过 LD_LIBRARY_PATH 注入。
#
# 用法：  bash tools/setup-browser.sh
# 仅需联网 + node/npm + dpkg-deb + apt-get（普通用户即可）。
# ============================================================================
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$(pwd)"

echo "==> 安装 npm 依赖（esbuild / puppeteer）"
npm install --no-audit --no-fund

echo "==> 下载 Chrome 158 headless-shell"
npx @puppeteer/browsers install chrome-headless-shell@158.0.8127.107

echo "==> 下载并解包系统动态库到 ./sysroot/root"
mkdir -p sysroot/apt/lists/partial sysroot/apt/cache/archives/partial sysroot/debs sysroot/root
APT_OPTS=(-o "Dir::State::lists=$ROOT/sysroot/apt/lists"
          -o "Dir::Etc::sourcelist=/etc/apt/sources.list"
          -o "Dir::Etc::sourceparts=/dev/null"
          -o "Dir::State::status=/var/lib/dpkg/status")
apt-get "${APT_OPTS[@]}" update || true
(
  cd sysroot/debs
  apt-get "${APT_OPTS[@]}" download \
    libnspr4 libnss3 libatk1.0-0 libatk-bridge2.0-0 libdbus-1-3 libxcomposite1 \
    libxdamage1 libxfixes3 libxrandr2 libgbm1 libxkbcommon0 libasound2 libatspi2.0-0 \
    libcups2 libpango-1.0-0 libcairo2 libx11-6 libxcb1 libxext6 libexpat1 \
    libdrm2 libwayland-server0 libxi6
)
for d in sysroot/debs/*.deb; do dpkg-deb -x "$d" sysroot/root; done

echo "==> （可选）安装中文字体以便截图检查；仅影响渲染，不影响验收"
(
  cd sysroot/debs
  apt-get "${APT_OPTS[@]}" download fonts-wqy-microhei fonts-wqy-zenhei || true
)
mkdir -p "$HOME/.local/share/fonts"
for d in sysroot/debs/fonts-wqy-*.deb; do [ -f "$d" ] && dpkg-deb -x "$d" sysroot/fonts || true; done
[ -d sysroot/fonts ] && cp -f sysroot/fonts/usr/share/fonts/truetype/wqy/*.ttc "$HOME/.local/share/fonts/" 2>/dev/null || true
fc-cache -f "$HOME/.local/share/fonts" >/dev/null 2>&1 || true

echo "==> 完成。运行：npm run build && npm test"
