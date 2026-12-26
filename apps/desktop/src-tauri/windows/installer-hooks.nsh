; The app was called "Pulse" up to 1.0.2. This installer knows an installation by its name, so under the new name it
; would put a second program into a second folder: the old shortcuts and start with Windows would keep opening the old
; version, and the old copy, which waits for the new version at its own place, would put itself back.
; So a copy called "Pulse" is updated where it is and takes the new name: one program, one entry in "Installed apps".
; This file is read before the installer's own names are set, so they are used only inside the macros.
!define OLD_NAME "Pulse"
!define RUN_KEY "Software\Microsoft\Windows\CurrentVersion\Run"
!define RUN_APPROVED_KEY "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run"
!define INSTALLED_APPS_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall"
Var OldFolder ; where a copy called "Pulse" lives; empty: there is none
Var OldTaken  ; 1: this version goes into that folder

; A shortcut to the old copy takes the new name; when there is one with the new name already, the old one goes.
!macro RENAME_OLD_SHORTCUT folder
  ${If} ${FileExists} "${folder}\${OLD_NAME}.lnk"
    !insertmacro IsShortcutTarget "${folder}\${OLD_NAME}.lnk" "$OldFolder\${MAINBINARYNAME}.exe"
    Pop $0
    ${If} $0 = 1
      ${If} ${FileExists} "${folder}\${PRODUCTNAME}.lnk"
        Delete "${folder}\${OLD_NAME}.lnk"
      ${Else}
        Rename "${folder}\${OLD_NAME}.lnk" "${folder}\${PRODUCTNAME}.lnk"
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend

!macro NSIS_HOOK_PREINSTALL
  StrCpy $OldTaken 0
  ReadRegStr $OldFolder SHCTX "${MANUKEY}\${OLD_NAME}" ""
  ${If} $OldFolder == ""
    StrCpy $OldFolder "$LOCALAPPDATA\${OLD_NAME}"
  ${EndIf}
  ${IfNot} ${FileExists} "$OldFolder\${MAINBINARYNAME}.exe"
    StrCpy $OldFolder ""
  ${EndIf}
  ${If} $OldFolder != ""
    ${If} $INSTDIR == $OldFolder
      StrCpy $OldTaken 1
    ${Else}
      ReadRegStr $R9 HKCU "${RUN_KEY}" "${PRODUCTNAME}"
      ; Nobody chose another folder, and nothing opens a copy under the new name: at most an update that was never
      ; finished left its program there. The old folder is the one in use.
      ${If} $INSTDIR == "$LOCALAPPDATA\${PRODUCTNAME}"
      ${AndIf} $R9 == ""
      ${AndIfNot} ${FileExists} "$SMPROGRAMS\${PRODUCTNAME}.lnk"
      ${AndIfNot} ${FileExists} "$DESKTOP\${PRODUCTNAME}.lnk"
        SetOutPath $OldFolder
        Delete "$INSTDIR\${MAINBINARYNAME}.exe"
        Delete "$INSTDIR\uninstall.exe"
        RMDir "$INSTDIR" ; only when it is empty
        StrCpy $INSTDIR $OldFolder
        StrCpy $OldTaken 1
      ${Else}
        ; Both copies are in use: each keeps its place, and the old one gets the new program too (below).
        !insertmacro CheckIfAppIsRunning "$OldFolder\${MAINBINARYNAME}.exe" "${PRODUCTNAME}"
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ${If} $OldFolder != ""
    ${If} $OldTaken = 1
      DeleteRegKey SHCTX "${INSTALLED_APPS_KEY}\${OLD_NAME}"
      DeleteRegKey SHCTX "${MANUKEY}\${OLD_NAME}"
      !insertmacro RENAME_OLD_SHORTCUT "$SMPROGRAMS"
      !insertmacro RENAME_OLD_SHORTCUT "$DESKTOP"
    ${Else}
      ; The old copy may look at its own program for a moment: try for ten seconds.
      ${For} $R7 1 20
        ClearErrors
        CopyFiles /SILENT /FILESONLY "$INSTDIR\${MAINBINARYNAME}.exe" "$OldFolder\${MAINBINARYNAME}.exe"
        ${IfNot} ${Errors}
          WriteRegStr SHCTX "${INSTALLED_APPS_KEY}\${OLD_NAME}" "DisplayVersion" "${VERSION}"
          ${ExitFor}
        ${EndIf}
        Sleep 500
      ${Next}
    ${EndIf}

    ; Start with Windows goes on under the new name, unless it was switched off in the Task Manager (first byte odd).
    ReadRegStr $R8 HKCU "${RUN_KEY}" "${OLD_NAME}"
    ${If} $R8 != ""
      StrCpy $R6 0
      System::Alloc 12
      Pop $R7
      System::Call 'advapi32::RegGetValueW(i 0x80000001, w "${RUN_APPROVED_KEY}", w "${OLD_NAME}", i 8, p 0, p R7, *i 12) i .R5'
      ${If} $R5 = 0
        System::Call '*$R7(&i1 .R6)'
        IntOp $R6 $R6 & 1
      ${EndIf}
      System::Free $R7
      ReadRegStr $R9 HKCU "${RUN_KEY}" "${PRODUCTNAME}"
      ${If} $R6 = 0
      ${AndIf} $R9 == ""
        WriteRegStr HKCU "${RUN_KEY}" "${PRODUCTNAME}" $R8
      ${EndIf}
      DeleteRegValue HKCU "${RUN_KEY}" "${OLD_NAME}"
      DeleteRegValue HKCU "${RUN_APPROVED_KEY}" "${OLD_NAME}"
    ${EndIf}
  ${EndIf}
  ; Windows keeps a program's old picture on its shortcuts until it is told that something changed.
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0x1000, p 0, p 0)'
!macroend
