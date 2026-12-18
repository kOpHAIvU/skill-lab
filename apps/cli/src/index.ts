/** Entry point for `npx skill-lab`. Commands arrive in PR 7 (`lint`, `check --level 0`). */
export const usage = `Usage: skill-lab <command> [path]

Commands:
  lint <path>              Static checks (coming in PR 7)
  check <path> --level N   Checks up to level N (coming in PR 7)
`;

export function run(args: string[]): { code: number; out: string } {
  if (args.length === 0 || args[0] === '--help' || args[0] === '-h') {
    return { code: 0, out: usage };
  }
  return { code: 2, out: `Unknown command: ${args[0]}\n\n${usage}` };
}
