@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

echo ==================================================
echo   agy-zh-prism 一键卸载程序
echo ==================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [错误] 未检测到 Node.js，请手动删除目录:
  echo        %%USERPROFILE%%\.gemini\config\plugins\agy-zh-prism
  echo.
  pause
  exit /b 1
)

node src\cli.mjs remove >nul 2>nul
node scripts\install-plugin.mjs uninstall
if errorlevel 1 (
  echo.
  echo [错误] 卸载过程中出现异常，请检查上方输出。
  pause
  exit /b 1
)

echo.
pause
endlocal
