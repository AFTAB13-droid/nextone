!macro customInit
  nsExec::ExecToLog 'taskkill /F /IM "Nexton.exe" /T'
!macroend

!macro customUnInit
  nsExec::ExecToLog 'taskkill /F /IM "Nexton.exe" /T'
!macroend
