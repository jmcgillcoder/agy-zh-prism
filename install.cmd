@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

echo ==================================================
echo   agy-zh-prism v1.0.0 一键安装程序
echo ==================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [错误] 未检测到 Node.js，请先安装 Node.js 22 或更高版本:
  echo        https://nodejs.org/
  echo.
  pause
  exit /b 1
)

set "NODE_MAJOR=0"
for /f "tokens=1 delims=." %%v in ('node -p "process.versions.node"') do set "NODE_MAJOR=%%v"
if %NODE_MAJOR% LSS 22 (
  echo [错误] 当前 Node.js 主版本为 %NODE_MAJOR%，需要 Node.js 22 或更高版本。
  echo.
  pause
  exit /b 1
)

node scripts\install-plugin.mjs install
if errorlevel 1 (
  echo.
  echo [错误] 安装过程中出现异常，请检查上方输出。
  pause
  exit /b 1
)

node src\cli.mjs inject >nul 2>nul

echo.
pause
endlocal
