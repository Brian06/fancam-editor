/** Anything that can turn instructions and facts into JSON. Swap the AI service by writing another one. */
export interface Provider {
  generate(prompt: { system: string; input: string; schema: object }, signal: AbortSignal): Promise<unknown>;
}
/** busy: quota or overload, worth trying later. setup: bad key or request. failed: unusable answer. */
export class ProviderError extends Error {
  constructor(readonly kind: 'busy' | 'setup' | 'failed', message: string) { super(message); }
}
