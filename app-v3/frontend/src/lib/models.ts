/* Models and the keys they need: the company keys live on the server. */
import type { Model, SystemStatus } from "@/api/types";

type Engine = Model["engine"];
const NAMES: Record<Engine, string> = { gemini: "Google", openrouter: "OpenRouter", openai: "OpenAI" };

export function engineName(engine: Engine): string {
  return NAMES[engine];
}

/** Why this engine cannot be used now; "" when it can (or when we do not know yet). */
export function engineProblem(engine: Engine, system: SystemStatus | undefined): string {
  if (!system || system.fake_ai || system.keys[engine]) return "";
  return `Na serwerze nie ma klucza ${NAMES[engine]}. Dodaje go administrator w ustawieniach serwera.`;
}
