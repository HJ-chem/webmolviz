#!/bin/bash
# Build, self-test and install to ~/Applications. Usage: bash build.sh
# 编译，自检通过后装到“用户目录/应用程序”
set -euo pipefail
cd "$(dirname "$0")"
fail() { echo; echo "✗ $1"; exit 1; }

[ "$(uname -s)" = Darwin ] || fail "This only builds on a Mac / 只能在 Mac 上编译"
[ "$(sw_vers -productVersion | cut -d. -f1)" -ge 12 ] || fail "macOS 12 or later is required / 需要 macOS 12 或更新的系统"
xcrun --find swiftc >/dev/null 2>&1 || fail "Run this first / 请先运行：xcode-select --install"
python3 prepare.py

NAME="WebMolViz.app"
BIN="Contents/MacOS/MoleculeViewer"
# 在系统临时目录里编译，不在“下载”里生成程序
WORK="$(mktemp -d "${TMPDIR:-/tmp}/molviewer-build.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT

echo "1/4 Compile 编译 ($(uname -m))"
xcrun swiftc -O -swift-version 5 -parse-as-library -target "$(uname -m)-apple-macos12.0" Sources/App.swift Sources/Convert.swift -o "$WORK/MoleculeViewer"

# 每次都在全新的位置组装：系统会按文件记住签名，重复使用旧文件可能被判为无效
assemble() {
  APP="$WORK/try$1/$NAME"
  mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
  cp Info.plist "$APP/Contents/Info.plist"
  cp -R web "$APP/Contents/Resources/web"
  cp AppIcon.icns examples/caffeine.xyz "$APP/Contents/Resources/"
  cat "$WORK/MoleculeViewer" >"$APP/$BIN"
  chmod 755 "$APP/$BIN"
  xattr -cr "$APP"                                 # 去掉“从网上下载”的标记，否则系统会拦
  codesign --force --sign - "$APP" 2>/dev/null     # 本机签名，不需要开发者账号
  codesign --verify --strict "$APP" || fail "签名没有成功"
}

# 被系统终止时，把系统记录的原因打印出来
diagnose() {
  echo
  echo "---- Diagnostics 诊断信息 ----"
  echo "macOS $(sw_vers -productVersion) ($(sw_vers -buildVersion))，退出码 $1"
  codesign -dv "$APP" 2>&1 | grep -E 'flags|Signature' || true
  xattr -lr "$APP" 2>/dev/null | sed 's/.*\.app/app/' | cut -d: -f2 | sort | uniq -c || true
  sleep 4
  local report
  report="$(find "$HOME/Library/Logs/DiagnosticReports" -name 'MoleculeViewer*.ips' -newer "$WORK/started" 2>/dev/null | tail -1 || true)"
  if [ -n "$report" ]; then grep -E '"(termination|exception|asi)"' "$report" | cut -c1-600 || true; else echo "No crash report 没有崩溃报告"; fi
  /usr/bin/log show --last 3m --style compact --predicate 'eventMessage CONTAINS "MoleculeViewer" AND process IN {"kernel", "amfid", "syspolicyd", "XProtectService", "runningboardd"}' 2>/dev/null | tail -12 | cut -c1-400 || true
  echo "------------------"
}

echo "2/4 Package 打包"
touch "$WORK/started"
passed=
for try in 1 2 3; do
  assemble "$try"
  [ "$try" = 1 ] && echo "3/4 Self-test 自检" || echo "      Killed by the system, signing again / 被系统终止，重新签名后再试 ($try/3)"
  code=0
  MOL_SELFTEST="$WORK/selftest.png" "$APP/$BIN" >"$WORK/selftest.log" 2>&1 || code=$?
  cat "$WORK/selftest.log"
  if [ "$code" = 0 ]; then passed=1; break; fi
  [ "$code" = 137 ] || break                       # 137 = 被强行终止，只有这种情况值得重试
  sleep 2
done
if [ -z "$passed" ]; then
  diagnose "$code"
  fail "Self-test failed, nothing was installed. Please open an issue with the output above, after removing personal paths. / 自检没有通过，没有安装。请去掉个人路径后，把上面的内容发到 issue"
fi

echo "4/4 Install 安装"
mkdir -p "$HOME/Applications"
DEST="$HOME/Applications/$NAME"
# Early builds used another bundle id; bring saved styles over once / 早期版本的标识不同，把存过的样式带过来一次
NEW="$HOME/Library/WebKit/local.moleculeviewer"
for OLD in "$HOME"/Library/WebKit/*.local.moleculeviewer; do
  if [ -d "$OLD" ] && [ ! -e "$NEW" ]; then cp -R "$OLD" "$NEW"; fi
done
if pkill -x MoleculeViewer; then echo "      已退出正在运行的旧版本"; sleep 1; fi
rm -rf "$DEST"
cp -R "$APP" "$DEST"
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$DEST" || true
echo
echo "✓ Installed 已安装到 $DEST"
open "$DEST"
