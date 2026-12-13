// A pool of varied Home-screen greetings — picked once per visit (see
// HomeView.tsx) rather than always showing the same line. Each has a variant
// without a name, since `displayName` resolves after HomeView mounts and the
// same random pick has to read naturally either way. Texts: lib/i18n (`ui`).
const GREETING_COUNT = 8;

export function pickGreetingIndex(): number {
  return Math.floor(Math.random() * GREETING_COUNT);
}

export function renderGreeting(index: number, t: (key: string) => string, name?: string): string {
  const i = index >= 0 && index < GREETING_COUNT ? index : 0;
  return name ? t(`ui.greeting${i}`).replace("{name}", name) : t(`ui.greetingPlain${i}`);
}
