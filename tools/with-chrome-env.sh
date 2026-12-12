#!/usr/bin/env bash
# 以工作区内的 sysroot 动态库启动无头 Chrome（无需 root 安装系统包）。
# 供 tests/ 下的脚本通过 CHROME_DEPS 覆盖 puppeteer 的环境使用。
export CHROME_DEPS="/workspace/sysroot/root/usr/lib/aarch64-linux-gnu:/workspace/sysroot/root/lib/aarch64-linux-gnu"
export LD_LIBRARY_PATH="$CHROME_DEPS"
exec "$@"
