; Manual install: an active editor must finish its own flush. Never kill a process.
!macro customCheckAppRunning
  ${nsProcess::FindProcess} "${APP_EXECUTABLE_FILENAME}" $R0
  ${If} $R0 == 0
    MessageBox MB_OK|MB_ICONEXCLAMATION "사이드메모장이 실행 중입니다. 알림 영역에서 사이드메모장을 종료한 후 다시 실행해 주세요." /SD IDOK
    SetErrorLevel 32
    Quit
  ${EndIf}
!macroend
