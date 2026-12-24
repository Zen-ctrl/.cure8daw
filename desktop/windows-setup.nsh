; Only the interactive wizard gets a welcome page. Electron Builder retains
; its standard update, install-mode, directory and uninstall handling.
!macro customWelcomePage
  !insertmacro skipPageIfUpdated
  !define MUI_WELCOMEPAGE_TITLE "Install ${UNINSTALL_DISPLAY_NAME}"
  !define MUI_WELCOMEPAGE_TEXT "Save your work and close CURE8 before continuing.$\r$\n$\r$\nFull includes a local model. Lite lets you connect or download one later.$\r$\n$\r$\nFull and Lite share one installation. Switching editions replaces the current app and keeps your settings."
  !insertmacro MUI_PAGE_WELCOME
!macroend

!macro customUnWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "Remove ${UNINSTALL_DISPLAY_NAME}"
  !define MUI_WELCOMEPAGE_TEXT "For an update or edition change, cancel and run the new installer instead.$\r$\n$\r$\nTo uninstall, save your work, quit CURE8 and back up files stored in the installation folder. The uninstaller removes the program. Projects stored elsewhere and your profile are kept."
  !insertmacro MUI_UNPAGE_WELCOME
!macroend
