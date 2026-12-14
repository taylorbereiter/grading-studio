// The optional direct connection. Drive sync works independently.
export function connect() {
  return { state: () => 'off', send: () => false, onRecord() {}, stop() {} };
}
