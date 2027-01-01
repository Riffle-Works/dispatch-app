; Dispatch's own steps in Tauri's installer.

; Into Programs\Dispatch. Tauri's default, %LOCALAPPDATA%\Dispatch, is where
; the core and the app keep a person's data.
!macro DISPATCH_ASIDE name
  ; A running program cannot be overwritten, but it can be renamed: agents'
  ; terminals are held by dispatch-core and go on through an update.
  ${If} ${FileExists} "$INSTDIR\${name}.exe"
    Delete "$INSTDIR\${name}.old"
    ${If} ${FileExists} "$INSTDIR\${name}.old"
      GetTempFileName $R9 "$INSTDIR"
      Delete $R9
      Rename "$INSTDIR\${name}.old" "$R9"
      Delete /REBOOTOK "$R9"
    ${EndIf}
    Rename "$INSTDIR\${name}.exe" "$INSTDIR\${name}.old"
  ${EndIf}
!macroend

!macro NSIS_HOOK_PREINSTALL
  StrCpy $INSTDIR "$LOCALAPPDATA\Programs\Dispatch"
  SetOutPath $INSTDIR
  !insertmacro DISPATCH_ASIDE "dispatch-core"
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ; Team invite links open Dispatch.
  WriteRegStr HKCU "Software\Classes\dispatch-join" "" "URL:Dispatch team invite"
  WriteRegStr HKCU "Software\Classes\dispatch-join" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\dispatch-join\shell\open\command" "" '"$INSTDIR\dispatch-app.exe" "%1"'
  ; A core still running is the old one; its terminals outlive it.
  ${If} ${FileExists} "$INSTDIR\dispatch-core.old"
    nsExec::Exec '"$INSTDIR\dispatch-core.exe" core restart'
    Pop $R9
    Delete "$INSTDIR\dispatch-core.old"
  ${EndIf}
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  nsExec::Exec '"$INSTDIR\dispatch-core.exe" core stop'
  Pop $R9
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  Delete "$INSTDIR\dispatch-core.old"
  DeleteRegKey HKCU "Software\Classes\dispatch-join"
!macroend
