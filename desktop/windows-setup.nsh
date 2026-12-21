; Only the interactive wizard gets a welcome page. Electron Builder retains
; its standard update, install-mode, directory and uninstall handling.
!macro customWelcomePage
  !insertmacro skipPageIfUpdated
  !define MUI_WELCOMEPAGE_TITLE "Install ${UNINSTALL_DISPLAY_NAME}"
  !define MUI_WELCOMEPAGE_TEXT "Save your work and close CURE8 before continuing.$\r$\n$\r$\nFull includes a local model. Lite lets you connect or download one later.$\r$\n$\r$\nFull and Lite share one installation. Switching editions replaces the current app and keeps your settings."
  !insertmacro MUI_PAGE_WELCOME
!macroend
