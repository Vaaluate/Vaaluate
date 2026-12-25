; Builds Vaaluate-Setup.exe. build-windows.sh passes VERSION, FILES (the unpacked app folder) and OUT.
Unicode true
ManifestDPIAware true
ManifestSupportedOS Win10
RequestExecutionLevel user ; installs for this player only, so Windows never asks for an administrator
SetCompressor /SOLID lzma

!include MUI2.nsh
!include FileFunc.nsh
!include LogicLib.nsh
!include WinVer.nsh
!include x64.nsh

!define ID app.vaaluate ; the same id the app uses for its settings folder and startup entry
!define UNINSTALL "Software\Microsoft\Windows\CurrentVersion\Uninstall\${ID}"
!define STARTUP "Software\Microsoft\Windows\CurrentVersion\Run"
!define WEBVIEW "Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"

Name "Vaaluate"
OutFile "${OUT}"
BrandingText "Vaaluate ${VERSION}"
InstallDir "$LOCALAPPDATA\Programs\Vaaluate"
InstallDirRegKey HKCU "${UNINSTALL}" InstallLocation
VIProductVersion "${VERSION}.0"
VIAddVersionKey ProductName "Vaaluate"
VIAddVersionKey FileDescription "Vaaluate Setup"
VIAddVersionKey FileVersion "${VERSION}"
VIAddVersionKey ProductVersion "${VERSION}"
VIAddVersionKey LegalCopyright "Copyright (c) 2026 Vyfloo. MIT licence."

!define MUI_ICON "..\..\src-tauri\icons\icon.ico"
!define MUI_UNICON "..\..\src-tauri\icons\icon.ico"
!define MUI_WELCOMEFINISHPAGE_BITMAP "side.bmp"
!define MUI_BGCOLOR 262626
!define MUI_TEXTCOLOR EEEEEE
!define MUI_ABORTWARNING

!define MUI_WELCOMEPAGE_TITLE "Install Vaaluate"
!define MUI_WELCOMEPAGE_TEXT "Price checks for Path of Exile 2, without leaving the game.$\r$\n$\r$\nVaaluate installs just for you and doesn't need administrator rights.$\r$\n$\r$\nThis product isn't affiliated with or endorsed by Grinding Gear Games in any way."
!define MUI_FINISHPAGE_TITLE "Vaaluate is ready"
!define MUI_FINISHPAGE_TEXT "In the game, hover over an item and press Ctrl+D.$\r$\n$\r$\nVaaluate sits behind the little arrow by the clock. Right-click it for settings."
!define MUI_FINISHPAGE_RUN "$INSTDIR\Vaaluate.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Start Vaaluate now"
!define MUI_FINISHPAGE_SHOWREADME
!define MUI_FINISHPAGE_SHOWREADME_TEXT "Add a desktop shortcut"
!define MUI_FINISHPAGE_SHOWREADME_NOTCHECKED
!define MUI_FINISHPAGE_SHOWREADME_FUNCTION DesktopShortcut
!define MUI_FINISHPAGE_NOREBOOTSUPPORT

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_PAGE_CUSTOMFUNCTION_SHOW LightCheckboxes
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

; Windows draws a themed checkbox in black text whatever colour it is given, which can't be read on the dark page.
Function LightCheckboxes
  System::Call 'uxtheme::SetWindowTheme(p $mui.FinishPage.Run, w " ", w " ")'
  SetCtlColors $mui.FinishPage.Run ${MUI_TEXTCOLOR} ${MUI_BGCOLOR}
  System::Call 'uxtheme::SetWindowTheme(p $mui.FinishPage.ShowReadme, w " ", w " ")'
  SetCtlColors $mui.FinishPage.ShowReadme ${MUI_TEXTCOLOR} ${MUI_BGCOLOR}
FunctionEnd

; Windows' own programs are started by their full path. By name alone, a file called taskkill.exe beside the installer would run instead.
; Windows won't replace or delete a running program, so ask, then close it. Older versions also left a copy waiting for the game.
!macro CloseVaaluate UN
Function ${UN}CloseVaaluate
  StrCpy $R1 0
  ${Do}
    ${IfNot} ${FileExists} "$INSTDIR\Vaaluate.exe"
      Return
    ${EndIf}
    ClearErrors
    FileOpen $R0 "$INSTDIR\Vaaluate.exe" a
    ${IfNot} ${Errors}
      FileClose $R0
      Return
    ${EndIf}
    ${If} $R1 = 0
      MessageBox MB_OKCANCEL|MB_ICONINFORMATION "Vaaluate is running. Press OK to close it and carry on." /SD IDOK IDOK close
      Abort
      close:
    ${ElseIf} $R1 > 10
      MessageBox MB_OK|MB_ICONSTOP "Vaaluate couldn't be closed. Quit it from its icon behind the little arrow by the clock, then try again." /SD IDOK
      SetErrorLevel 2
      Abort
    ${EndIf}
    nsExec::Exec '"$SYSDIR\taskkill.exe" /F /IM Vaaluate.exe'
    Pop $R0
    Sleep 500
    IntOp $R1 $R1 + 1
  ${Loop}
FunctionEnd
!macroend
!insertmacro CloseVaaluate ""
!insertmacro CloseVaaluate "un."

Function .onInit
  ${IfNot} ${RunningX64}
  ${OrIfNot} ${AtLeastWin10}
    MessageBox MB_OK|MB_ICONSTOP "Vaaluate needs 64-bit Windows 10 or 11." /SD IDOK
    SetErrorLevel 2
    Abort
  ${EndIf}
FunctionEnd

Function DesktopShortcut
  CreateShortcut "$DESKTOP\Vaaluate.lnk" "$INSTDIR\Vaaluate.exe"
FunctionEnd

; Sets $R0 to the version of the Microsoft component that draws the overlay, or to nothing.
Function FindWebView
  ReadRegStr $R0 HKLM "SOFTWARE\${WEBVIEW}" pv
  ${If} $R0 == ""
  ${OrIf} $R0 == "0.0.0.0"
    ReadRegStr $R0 HKCU "SOFTWARE\${WEBVIEW}" pv
  ${EndIf}
  ${If} $R0 == "0.0.0.0"
    StrCpy $R0 ""
  ${EndIf}
FunctionEnd

Section
  Call CloseVaaluate
  nsExec::Exec '"$SYSDIR\taskkill.exe" /F /IM vaaluate-link.exe' ; the browser starts it again by itself
  Pop $R0
  Sleep 200
  SetOutPath "$INSTDIR"
  SetOverwrite on
  File "${FILES}\Vaaluate.exe"
  File "${FILES}\WebView2Loader.dll"
  File "${FILES}\LICENSE"
  File "${FILES}\THIRD_PARTY_NOTICES.txt"
  File "${FILES}\vaaluate-link.exe"
  File "${FILES}\browser-link.json"
  File /r "${FILES}\browser-extension"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$SMPROGRAMS\Vaaluate.lnk" "$INSTDIR\Vaaluate.exe"

  WriteRegStr HKCU "${UNINSTALL}" DisplayName "Vaaluate"
  WriteRegStr HKCU "${UNINSTALL}" DisplayVersion "${VERSION}"
  WriteRegStr HKCU "${UNINSTALL}" DisplayIcon "$INSTDIR\Vaaluate.exe"
  WriteRegStr HKCU "${UNINSTALL}" InstallLocation "$INSTDIR"
  WriteRegStr HKCU "${UNINSTALL}" UninstallString '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${UNINSTALL}" QuietUninstallString '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${UNINSTALL}" NoModify 1
  WriteRegDWORD HKCU "${UNINSTALL}" NoRepair 1
  SectionGetSize 0 $R0
  WriteRegDWORD HKCU "${UNINSTALL}" EstimatedSize $R0

  Call FindWebView
  ${If} $R0 == ""
    DetailPrint "Downloading Microsoft Edge WebView2, which draws the overlay..."
    InitPluginsDir
    nsExec::Exec '"$SYSDIR\curl.exe" --fail --silent --location --proto =https --max-time 120 -o "$PLUGINSDIR\webview2.exe" "https://go.microsoft.com/fwlink/p/?LinkId=2124703"'
    Pop $R0
    ${If} $R0 == 0
      DetailPrint "Installing Microsoft Edge WebView2..."
      ExecWait '"$PLUGINSDIR\webview2.exe" /silent /install'
    ${EndIf}
    Call FindWebView
    ${If} $R0 == ""
      MessageBox MB_OK|MB_ICONEXCLAMATION "Vaaluate is installed, but it also needs Microsoft Edge WebView2, which couldn't be downloaded.$\r$\n$\r$\nSearch for $\"WebView2 Runtime$\" on Microsoft's site and install it, then start Vaaluate." /SD IDOK
    ${EndIf}
  ${EndIf}

  ; "Open on startup" was on: point it at this folder. Older versions waited for the game here instead, which is gone.
  ReadRegStr $R0 HKCU "${STARTUP}" "${ID}"
  StrCpy $R1 $R0 "" -6
  ${If} $R1 == "--wait"
    DeleteRegValue HKCU "${STARTUP}" "${ID}"
  ${ElseIf} $R0 != ""
    WriteRegStr HKCU "${STARTUP}" "${ID}" '"$INSTDIR\Vaaluate.exe" --startup'
  ${EndIf}

  ; Vaaluate's own update button runs this file with /S /UPDATE, so nothing else would start it again.
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/UPDATE" $R1
  ${IfNot} ${Errors}
    Exec '"$INSTDIR\Vaaluate.exe" --updated'
  ${EndIf}
SectionEnd

Section Uninstall
  Call un.CloseVaaluate
  !macro ForgetBrowser NAME
    DeleteRegKey HKCU "Software\${NAME}\NativeMessagingHosts\${ID}"
  !macroend
  !insertmacro ForgetBrowser "Google\Chrome"
  !insertmacro ForgetBrowser "Microsoft\Edge"
  !insertmacro ForgetBrowser "BraveSoftware\Brave-Browser"
  !insertmacro ForgetBrowser "Vivaldi"
  !insertmacro ForgetBrowser "Chromium"
  nsExec::Exec '"$SYSDIR\taskkill.exe" /F /IM vaaluate-link.exe'
  Pop $R0
  Sleep 200
  ; Only Vaaluate's own files. Anything else in the folder stays.
  Delete "$INSTDIR\Vaaluate.exe"
  Delete "$INSTDIR\WebView2Loader.dll"
  Delete "$INSTDIR\LICENSE"
  Delete "$INSTDIR\THIRD_PARTY_NOTICES.txt"
  Delete "$INSTDIR\vaaluate-link.exe"
  Delete "$INSTDIR\browser-link.json"
  Delete "$INSTDIR\browser-extension\manifest.json"
  Delete "$INSTDIR\browser-extension\background.js"
  Delete "$INSTDIR\browser-extension\icon.png"
  RMDir "$INSTDIR\browser-extension"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  Delete "$SMPROGRAMS\Vaaluate.lnk"
  Delete "$DESKTOP\Vaaluate.lnk"
  DeleteRegValue HKCU "${STARTUP}" "${ID}"
  DeleteRegKey HKCU "${UNINSTALL}"
  RMDir /r "$LOCALAPPDATA\${ID}" ; what WebView2 keeps between runs
  RMDir /r "$TEMP\vaaluate-update"
  Delete "$APPDATA\${ID}\trade-log.txt"
  Delete "$APPDATA\${ID}\trade-log-older.txt"
  Delete "$APPDATA\${ID}\settings.new"
  ${If} ${FileExists} "$APPDATA\${ID}\settings.json"
    MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Delete your Vaaluate settings too?$\r$\n$\r$\nChoose No to keep your keys and league for next time." /SD IDNO IDNO keep
    Delete "$APPDATA\${ID}\settings.json"
    keep:
  ${EndIf}
  RMDir "$APPDATA\${ID}" ; only goes if it is empty
SectionEnd
