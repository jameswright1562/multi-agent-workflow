/**
 * PowerShell command execution tool
 * Uses Bun.spawn for shell commands
 */

export interface PowerShellOptions {
  command: string;
  workdir?: string;
  timeout?: number;
}

export interface PowerShellResult {
  stdout: string;
  stderr: string;
  exitCode: number;
  success: boolean;
}

export async function powershell(options: PowerShellOptions): Promise<PowerShellResult> {
  const { command, workdir, timeout = 120000 } = options;
  const shell = process.platform === "win32" ? "powershell.exe" : "pwsh";
  const flag = "-Command";

  const shellCommand = workdir
    ? `cd "${workdir}"; ${command}`
    : command;

  try {
    const proc = Bun.spawn([shell, flag, shellCommand], {
      timeout,
    });

    const [stdout, stderr] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
    ]);

    const exitCode = await proc.exited;

    return {
      stdout: stdout.trim(),
      stderr: stderr.trim(),
      exitCode,
      success: exitCode === 0,
    };
  } catch (error) {
    return {
      stdout: "",
      stderr: error instanceof Error ? error.message : String(error),
      exitCode: 1,
      success: false,
    };
  }
}
