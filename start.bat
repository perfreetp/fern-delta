@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================
echo   野考日志 - 野外考察日志编辑器
echo ============================================
where node >nul 2>nul
if errorlevel 1 (
  echo [错误] 未检测到 Node.js，请先安装 Node.js 22+ : https://nodejs.org/
  pause
  exit /b 1
)
if not exist node_modules (
  echo [1/3] 安装依赖...
  call npm install
  if errorlevel 1 ( pause & exit /b 1 )
)
if not exist dist\index.html (
  echo [2/3] 构建前端...
  call npm run build
  if errorlevel 1 ( pause & exit /b 1 )
)
echo [3/3] 启动服务，浏览器访问 http://localhost:8787
echo 按 Ctrl+C 停止。
call npm start
pause
