!define USER_PATH_SCRIPT "\
$$ErrorActionPreference = 'Stop'; \
$$bin = $$env:INSTALLER_BIN.Trim().Trim([char]34).Trim().TrimEnd('\'); \
$$key = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('Environment'); \
$$kind = if ($$key.GetValueNames() -contains 'Path') { $$key.GetValueKind('Path') } else { 'ExpandString' }; \
$$path = [string]$$key.GetValue('Path', '', 'DoNotExpandEnvironmentNames'); \
$$entries = @($$path -split ';'); \
$$others = @($$entries | Where-Object { $$_.Trim().Trim([char]34).Trim().TrimEnd('\') -ne $$bin }); \
if ($$env:INSTALLER_PATH_CHANGE -eq 'add') { \
  if ($$others.Count -eq $$entries.Count) { \
    $$key.SetValue('Path', $$(if ($$path -eq '' -or $$path.EndsWith(';')) { $$path + $$bin } else { $$path + ';' + $$bin }), $$kind) \
  } \
} elseif ($$others.Count -ne $$entries.Count) { \
  $$key.SetValue('Path', ($$others -join ';'), $$kind) \
}"

!macro changeUserPath change
  System::Call 'Kernel32::SetEnvironmentVariable(t "INSTALLER_BIN", t "$INSTDIR\bin")i'
  System::Call 'Kernel32::SetEnvironmentVariable(t "INSTALLER_PATH_CHANGE", t "${change}")i'
  Push $0
  nsExec::Exec `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "${USER_PATH_SCRIPT}"`
  Pop $0
  System::Call 'Kernel32::SetEnvironmentVariable(t "INSTALLER_BIN", p 0)i'
  System::Call 'Kernel32::SetEnvironmentVariable(t "INSTALLER_PATH_CHANGE", p 0)i'
  ${if} $0 == "0"
    SendMessage 0xFFFF 0x1A 0 "STR:Environment" /TIMEOUT=5000
  ${else}
    DetailPrint "Updating user PATH failed ($0)"
  ${endIf}
  Pop $0
!macroend

!macro customInstall
  !insertmacro changeUserPath add
!macroend

!macro customUnInstall
  ${ifNot} ${isUpdated}
    !insertmacro changeUserPath remove
    DeleteRegKey HKCU "Software\Classes\Directory\shell\${PRODUCT_NAME}"
    DeleteRegKey HKCU "Software\Classes\Directory\Background\shell\${PRODUCT_NAME}"
    DeleteRegKey HKCU "Software\Classes\*\shell\${PRODUCT_NAME}"
  ${endIf}
!macroend
