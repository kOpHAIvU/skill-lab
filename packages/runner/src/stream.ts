/**
 * Reads `claude -p --output-format stream-json --verbose` output, one JSON object per line, and decides when a short
 * trigger run can stop: at the first Skill call or the first other action (spec §10.2 step 5).
 */

/** What Claude did first. `none` means it answered without calling any tool. */
export type Choice = { kind: 'skill'; skill: string } | { kind: 'action'; tool: string } | { kind: 'none' };

export interface Usage {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens: number;
  cache_creation_input_tokens: number;
}

export interface RunOutcome {
  /** Undefined while the run has not chosen yet; `none` once it finished without a tool call. */
  choice?: Choice;
  /** Model named by the API responses, which can differ from the one asked for. */
  model_served?: string;
  usage: Usage;
  /** From the final result event; null when the run was stopped before it, so the caller estimates. */
  cost_usd: number | null;
  turns: number;
  duration_ms?: number;
  /** The run ended with an error result, or the process failed. */
  error?: string;
  /** Lines that were not JSON or not in the expected shape; kept small for the summary. */
  unparsed: number;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** Skill names as the Skill tool receives them: `write-spec`, `/write-spec` or `plugin:write-spec`. */
export function skillName(input: unknown): string | undefined {
  if (!isObj(input)) return undefined;
  const raw = input['skill'] ?? input['command'] ?? input['name'];
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  return raw.trim().replace(/^\//, '').split(/\s/)[0];
}

export interface WatcherOptions {
  /** Stop at the first choice (trigger runs). Benchmark runs follow the whole session. Default true. */
  stopAtChoice?: boolean;
}

export class TriggerWatcher {
  constructor(private readonly opts: WatcherOptions = {}) {}
  /** Final text of the session, from the result event. */
  output = '';
  /** Every skill the session invoked, in order of first use. */
  readonly skillsUsed: string[] = [];
  private readonly state: RunOutcome = {
    usage: { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
    cost_usd: null,
    turns: 0,
    unparsed: 0,
  };
  private finalUsage = false;

  /** Feeds one line of output. Returns `stop` once the run has made its first choice. */
  push(line: string): 'continue' | 'stop' {
    if (!line.trim()) return 'continue';
    let event: unknown;
    try {
      event = JSON.parse(line);
    } catch {
      this.state.unparsed += 1;
      return 'continue';
    }
    if (!isObj(event) || typeof event['type'] !== 'string') {
      this.state.unparsed += 1;
      return 'continue';
    }
    switch (event['type']) {
      case 'assistant':
        return this.assistant(event['message']);
      case 'result':
        this.result(event);
        return 'stop';
      default:
        return 'continue';
    }
  }

  private assistant(message: unknown): 'continue' | 'stop' {
    if (!isObj(message)) {
      this.state.unparsed += 1;
      return 'continue';
    }
    if (typeof message['model'] === 'string') this.state.model_served = message['model'];
    const u = message['usage'];
    if (isObj(u) && !this.finalUsage) {
      this.state.usage.input_tokens += n(u['input_tokens']);
      this.state.usage.output_tokens += n(u['output_tokens']);
      this.state.usage.cache_read_input_tokens += n(u['cache_read_input_tokens']);
      this.state.usage.cache_creation_input_tokens += n(u['cache_creation_input_tokens']);
    }
    const content = Array.isArray(message['content']) ? message['content'] : [];
    for (const block of content) {
      if (!isObj(block) || block['type'] !== 'tool_use') continue;
      const tool = typeof block['name'] === 'string' ? block['name'] : 'unknown';
      const skill = tool === 'Skill' ? skillName(block['input']) : undefined;
      if (skill && !this.skillsUsed.includes(skill)) this.skillsUsed.push(skill);
      this.state.choice ??= skill ? { kind: 'skill', skill } : { kind: 'action', tool };
    }
    return this.state.choice && this.opts.stopAtChoice !== false ? 'stop' : 'continue';
  }

  private result(event: Record<string, unknown>): void {
    this.state.choice ??= { kind: 'none' };
    this.state.turns = n(event['num_turns']);
    if (typeof event['duration_ms'] === 'number') this.state.duration_ms = event['duration_ms'];
    if (typeof event['total_cost_usd'] === 'number') this.state.cost_usd = event['total_cost_usd'];
    if (typeof event['result'] === 'string') this.output = event['result'];
    const u = event['usage'];
    if (isObj(u)) {
      this.finalUsage = true;
      this.state.usage = {
        input_tokens: n(u['input_tokens']),
        output_tokens: n(u['output_tokens']),
        cache_read_input_tokens: n(u['cache_read_input_tokens']),
        cache_creation_input_tokens: n(u['cache_creation_input_tokens']),
      };
    }
    if (event['is_error'] === true || (typeof event['subtype'] === 'string' && event['subtype'] !== 'success')) {
      this.state.error = typeof event['result'] === 'string' ? event['result'].slice(0, 300) : String(event['subtype']);
    }
  }

  get done(): boolean {
    return this.state.choice !== undefined;
  }

  outcome(): RunOutcome {
    return structuredClone(this.state);
  }
}
