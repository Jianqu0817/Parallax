Unicode true
RequestExecutionLevel user
ManifestDPIAware true
SetCompressor /SOLID lzma
SetCompressorDictSize 32
SetDatablockOptimize on
!include "MUI2.nsh"
!include "x64.nsh"
!include "FileFunc.nsh"
!define APP_ID "Parallax.Desktop"
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_ID}"
!define LOGO "${SOURCE}\resources\app\renderer\brand\parallax.ico"

Name "Parallax · 视差"
OutFile "${OUTPUT}"
InstallDir "$LOCALAPPDATA\Programs\Parallax"
BrandingText "Parallax   /   ${VERSION}   ·   x64"
VIProductVersion "${NUMERIC_VERSION}"
VIAddVersionKey "ProductName" "Parallax"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "FileDescription" "Parallax · 视差 安装程序"
VIAddVersionKey "FileVersion" "${NUMERIC_VERSION}"
VIAddVersionKey "LegalCopyright" "Parallax · Jianqu0817"

!define MUI_ICON "${LOGO}"
!define MUI_UNICON "${LOGO}"
!define MUI_WELCOMEFINISHPAGE_BITMAP "${STAGE}\welcome.bmp"
!define MUI_UNWELCOMEFINISHPAGE_BITMAP "${STAGE}\welcome.bmp"
!define MUI_WELCOMEPAGE_TITLE "安装 Parallax · 视差"
!define MUI_WELCOMEPAGE_TEXT "阅读论文，记录自己的判断，和小Z一起核对证据。$\r$\n$\r$\n安装到当前 Windows 账户，无需管理员权限。学习记录和模型设置将保留在原位置。$\r$\n$\r$\n如果旧版仍在运行，请先从托盘完全退出。"
!insertmacro MUI_PAGE_WELCOME
!define MUI_COMPONENTSPAGE_TEXT_TOP "选择要安装的项目。程序和学习数据分开保存。"
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\app\Parallax.exe"
!define MUI_FINISHPAGE_RUN_TEXT "启动 Parallax"
!define MUI_FINISHPAGE_TITLE "Parallax 已安装"
!define MUI_FINISHPAGE_TEXT "现在可以从开始菜单打开视差。$\r$\n$\r$\n首次使用可直接阅读本地资料。要向小Z提问，请在「外观与偏好 → 模型配置」中设置模型。"
!insertmacro MUI_PAGE_FINISH
!define MUI_UNCONFIRMPAGE_TEXT_TOP "将移除 Parallax 程序与快捷方式。你的工作区、笔记、历史对话和模型设置将保留。请先从托盘完全退出应用。"
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_UNPAGE_FINISH
!insertmacro MUI_LANGUAGE "SimpChinese"

!macro CheckClosed
  nsProcess::_FindProcess "Parallax.exe"
  Pop $0
  nsProcess::_Unload
  ${If} $0 == 0
    MessageBox MB_OK|MB_ICONEXCLAMATION "请先从托盘完全退出 Parallax，再重试。" /SD IDOK
    SetErrorLevel 2
    Abort
  ${EndIf}
!macroend

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_OK|MB_ICONSTOP "此版本需要 64 位 Windows。" /SD IDOK
    Abort
  ${EndIf}
  SetRegView 64
  SetShellVarContext current
  ReadRegStr $0 HKCU "${KEY}" "InstallLocation"
  ${If} $0 != ""
    StrCpy $INSTDIR "$0"
  ${EndIf}
FunctionEnd

Section "Parallax · 视差（含开始菜单快捷方式）" Application
  SectionIn RO
  !insertmacro CheckClosed
  ; Never install over a portable copy, an unrelated app folder, or a previous failed upgrade.
  IfFileExists "$INSTDIR\app\*.*" 0 prepare
  IfFileExists "$INSTDIR\app\.parallax-install" prepare
  MessageBox MB_OK|MB_ICONSTOP "安装目录已有其他文件，请先检查 $INSTDIR\app。" /SD IDOK
  Abort
prepare:
  IfFileExists "$INSTDIR\app.new\*.*" conflict
  IfFileExists "$INSTDIR\app.old\*.*" conflict
  SetOutPath "$INSTDIR\app.new"
  SetOverwrite on
  File /r "${SOURCE}\*"
  FileOpen $1 "$INSTDIR\app.new\.parallax-install" w
  FileWrite $1 "${VERSION}"
  FileClose $1
  SetOutPath "$INSTDIR"
  ClearErrors
  IfFileExists "$INSTDIR\app\.parallax-install" 0 activate
  Rename "$INSTDIR\app" "$INSTDIR\app.old"
  IfErrors conflict
activate:
  Rename "$INSTDIR\app.new" "$INSTDIR\app"
  IfErrors rollback
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  SetOutPath "$INSTDIR\app"
  CreateShortCut "$SMPROGRAMS\Parallax.lnk" "$INSTDIR\app\Parallax.exe" "" "$INSTDIR\app\Parallax.exe" 0
  WinShell::SetLnkAUMI "$SMPROGRAMS\Parallax.lnk" "${APP_ID}"
  WriteRegStr HKCU "${KEY}" "DisplayName" "Parallax · 视差"
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${KEY}" "Publisher" "Jianqu0817"
  WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\app\Parallax.exe,0"
  WriteRegStr HKCU "${KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR\app" "/S=0K" $1 $2 $3
  WriteRegDWORD HKCU "${KEY}" "EstimatedSize" $1
  IfFileExists "$INSTDIR\app.old\.parallax-install" 0 done
  StrCpy $R9 "$INSTDIR\app.old"
  !include "${STAGE}\installed-files.nsh"
  Delete "$R9\.parallax-install"
  RMDir "$R9"
  Goto done
rollback:
  IfFileExists "$INSTDIR\app.old\.parallax-install" 0 conflict
  Rename "$INSTDIR\app.old" "$INSTDIR\app"
conflict:
  MessageBox MB_OK|MB_ICONSTOP "无法替换程序文件。请关闭视差，检查 $INSTDIR 中的 app.new 和 app.old 目录后重试。" /SD IDOK
  Abort
done:
SectionEnd

Section "创建桌面快捷方式" DesktopLink
  SetOutPath "$INSTDIR\app"
  CreateShortCut "$DESKTOP\Parallax.lnk" "$INSTDIR\app\Parallax.exe" "" "$INSTDIR\app\Parallax.exe" 0
  WinShell::SetLnkAUMI "$DESKTOP\Parallax.lnk" "${APP_ID}"
SectionEnd

!insertmacro MUI_FUNCTION_DESCRIPTION_BEGIN
  !insertmacro MUI_DESCRIPTION_TEXT ${Application} "仅为当前用户安装到 $INSTDIR。不会迁移或覆盖个人学习资料。"
  !insertmacro MUI_DESCRIPTION_TEXT ${DesktopLink} "在桌面放置一个带有视差标志的快捷方式。"
!insertmacro MUI_FUNCTION_DESCRIPTION_END

Section "Uninstall"
  SetRegView 64
  SetShellVarContext current
  ReadRegStr $0 HKCU "${KEY}" "InstallLocation"
  StrCmp "$0" "$INSTDIR" +2
  Abort
  IfFileExists "$INSTDIR\app\.parallax-install" +2
  Abort
  !insertmacro CheckClosed
  SetOutPath "$TEMP"
  StrCpy $R9 "$INSTDIR\app"
  !include "${STAGE}\installed-files.nsh"
  Delete "$R9\.parallax-install"
  RMDir "$R9"
  Delete "$SMPROGRAMS\Parallax.lnk"
  Delete "$DESKTOP\Parallax.lnk"
  DeleteRegKey HKCU "${KEY}"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
