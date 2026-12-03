!macro customInit
  nsExec::ExecToStack 'taskkill /F /IM "Nexton.exe" /T'
  Pop $0
!macroend

!macro customUnInit
  nsExec::ExecToStack 'taskkill /F /IM "Nexton.exe" /T'
  Pop $0
!macroend
