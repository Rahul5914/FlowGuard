export function startApp(options?: { port?: number; outsideOrigin?: string }): Promise<{ origin: string; close: () => Promise<void> }>;
