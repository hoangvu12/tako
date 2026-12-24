; What lets Chrome, Edge and Brave start the app for its extension. Without it the extension removes itself from the browser.
!macro removeBrowserRelay BROWSER_KEY
  ReadRegStr $R0 HKCU "${BROWSER_KEY}\NativeMessagingHosts\com.tako.browser_relay" ""
  DeleteRegKey HKCU "${BROWSER_KEY}\NativeMessagingHosts\com.tako.browser_relay"
  ${GetParent} "$R0" $R1
  ${If} $R0 != ""
  ${AndIf} ${FileExists} "$R1\relay.bat"
    Delete "$R1\com.tako.browser_relay.json"
    Delete "$R1\relay.bat"
    Delete "$R1\running"
    RMDir /r "$R1\extension"
    RMDir /r "$R1\addresses"
    RMDir "$R1"
  ${EndIf}
!macroend

!macro customUnInstall
  ${IfNot} ${isUpdated}
    !insertmacro removeBrowserRelay "Software\Google\Chrome"
    !insertmacro removeBrowserRelay "Software\Microsoft\Edge"
  ${EndIf}
!macroend
