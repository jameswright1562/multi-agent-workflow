/**
 * Bash command execution tool
 * Uses Bun's native $ API for shell commands
 * Handles cross-platform shell detection
 */

export interface BashOptions {
  command: string;
  workdir?: string;
  timeout?: number;
}

export interface BashResult {
  stdout: string;
  stderr: string;
  exitCode: number;
  success: boolean;
}

function getShell(): { shell: string; flag: string } {
  if (process.platform === "win32") {
    return { shell: "powershell.exe", flag: "-Command" };
  }
  return { shell: "sh", flag: "-c" };
}

export async function bash(options: BashOptions): Promise<BashResult> {
  const { command, workdir, timeout = 120000 } = options;
  const { shell, flag } = getShell();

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
