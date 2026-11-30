' Runs one of this repo's npm scripts with no console window, for Task Scheduler.
' Task Scheduler runs an "interactive only" task in a visible cmd.exe window, which pops
' in front of everything each run, and closing that window kills the run. Pointing the
' task at this script instead keeps the same command and log, just hidden.
'
' Usage (as the task's action):
'   wscript.exe //B //Nologo "<repo>\tools\run-task-hidden.vbs" <npm-script> <log-file>
' Example: ... run-task-hidden.vbs watch watch.log
'
' The log file lives in <repo>\.cache\. The script waits for the run and exits with its code.

Option Explicit
Dim fso, shell, root, script, logName, cmd, rc

Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

If WScript.Arguments.Count < 2 Then
  WScript.Quit 2
End If

script = WScript.Arguments(0)
logName = WScript.Arguments(1)
root = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))

cmd = "cmd.exe /c set ""PATH=C:\Program Files\nodejs;%PATH%"" && cd /d """ & root & """ && npm run " & script & _
      " >> """ & root & "\.cache\" & logName & """ 2>&1"

' 0 = hidden window, True = wait so the task shows as running until the run ends.
rc = shell.Run(cmd, 0, True)
WScript.Quit rc
