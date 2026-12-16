// Quoting for the commands this tool prints.
export const dq = (s) => `"${s}"`;
// One word for a POSIX shell: in single quotes, each ' inside as '\''.
export const shellQuote = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
