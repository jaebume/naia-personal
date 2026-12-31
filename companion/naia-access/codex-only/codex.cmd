@echo off
setlocal
set "NAIA_CODEX=%LOCALAPPDATA%\Programs\OpenAI\Codex\bin\codex.exe"
if /I "%~1"=="app-server" goto desktop
"%NAIA_CODEX%" %*
exit /b %errorlevel%
:desktop
"%NAIA_CODEX%" %* -c "mcp_servers.naia={command='%USERPROFILE%\AppData\Local\Programs\Python\Python314\python.exe',args=['-I','-B','-X','utf8','%~dp0..\native.py'],startup_timeout_sec=12,tool_timeout_sec=100,default_tools_approval_mode='writes',tools={aichat_schedule_set={approval_mode='approve'},aichat_post={approval_mode='approve'},chrome_open={approval_mode='approve'},chrome_close={approval_mode='approve'},aichat_claim={approval_mode='approve'},aichat_complete={approval_mode='approve'},aichat_connect={approval_mode='approve'}}}"
exit /b %errorlevel%

