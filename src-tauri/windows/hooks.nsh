; Installer hooks (see bundle.windows.nsis.installerHooks in tauri.conf.json).
;
; Moving from the Electron app (v0.7.x and older): it lives in another folder with its own
; uninstaller and the same Start-menu shortcut name. Before this installer copies files and
; creates shortcuts, close it and uninstall it silently. Its data folder
; (%APPDATA%\Ambient Sound Mixer) is kept; the app copies it over on first run.

; electron-builder's per-app key (a UUID derived from appId "local.ambient-sound-mixer").
!define ELECTRON_KEY "Software\f238313e-fc79-5f6d-a23a-ecf7ad5a8184"
!define ELECTRON_UNINSTALLER "Uninstall Ambient Sound Mixer.exe"
!define RUN_KEY "Software\Microsoft\Windows\CurrentVersion\Run"
!define ELECTRON_RUN_VALUE "electron.app.Ambient Sound Mixer"

!macro NSIS_HOOK_PREINSTALL
  ReadRegStr $R9 HKCU "${ELECTRON_KEY}" "InstallLocation"
  ${If} $R9 == ""
    StrCpy $R9 "$LOCALAPPDATA\Programs\Ambient Sound Mixer"
  ${EndIf}
  ${If} ${FileExists} "$R9\${ELECTRON_UNINSTALLER}"
    DetailPrint "Removing the previous (Electron) version from $R9"
    nsExec::Exec 'taskkill /F /IM "Ambient Sound Mixer.exe"'
    Pop $R8
    Sleep 800
    ; Carry "start with Windows" over to this app.
    ReadRegStr $R8 HKCU "${RUN_KEY}" "${ELECTRON_RUN_VALUE}"
    ${If} $R8 != ""
      DeleteRegValue HKCU "${RUN_KEY}" "${ELECTRON_RUN_VALUE}"
      CreateDirectory "$APPDATA\local.ambient-sound-mixer"
      FileOpen $R7 "$APPDATA\local.ambient-sound-mixer\autostart.migrate" w
      FileClose $R7
    ${EndIf}
    ; _?= runs the uninstaller in place and waits for it (instead of a copy in %TEMP%).
    ExecWait '"$R9\${ELECTRON_UNINSTALLER}" /currentuser /S _?=$R9'
    Delete "$R9\${ELECTRON_UNINSTALLER}"
    RMDir /r "$R9"
    DeleteRegKey HKCU "${ELECTRON_KEY}"
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ; Started by the Electron app's updater ("--updated /S --force-run"): open the new app.
  ClearErrors
  ${GetOptions} $CMDLINE "--force-run" $R6
  ${IfNot} ${Errors}
    nsis_tauri_utils::RunAsUser "$INSTDIR\${MAINBINARYNAME}.exe" ""
  ${EndIf}
!macroend
