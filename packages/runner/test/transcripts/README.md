# Transcripts

Hand-written in the shape of `claude -p --output-format stream-json --verbose` output (Claude Code 2.1.x): one JSON
event per line, `system` init, `assistant` messages with `tool_use` blocks, `user` tool results and a final `result`.
They are not recordings. Replace them with recorded runs once qualify.yml has a reference model and a key, and keep
them when Claude Code's output changes, so the parser is tested against every shape it has seen.
