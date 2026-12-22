import fs from "node:fs";
import path from "node:path";

const TOKEN_PATTERNS = [
  /gsk_[a-zA-Z0-9]{20,}/g,
  /ghp_[a-zA-Z0-9]{20,}/g,
  /github_pat_[a-zA-Z0-9_]{20,}/g,
  /squ_[a-zA-Z0-9]{20,}/g,
  /[a-f0-9]{40}/g, // long hex tokens
  /[a-f0-9]{64}/g
];

export function redactSecrets(text: string): string {
  let cleaned = text;
  for (const pattern of TOKEN_PATTERNS) {
    cleaned = cleaned.replace(pattern, "[REDACTED]");
  }
  return cleaned;
}

export class RunLogger {
  private logFilePath: string;
  private jsonlFilePath: string;

  constructor(runId: string) {
    const runDir = path.resolve(process.cwd(), "runs", runId);
    fs.mkdirSync(runDir, { recursive: true });
    this.logFilePath = path.join(runDir, "run.log");
    this.jsonlFilePath = path.join(runDir, "events.jsonl");
  }

  public log(step: string, message: string): void {
    const timestamp = new Date().toISOString();
    const cleanMessage = redactSecrets(message);
    const line = `[${timestamp}] [${step}] ${cleanMessage}\n`;
    fs.appendFileSync(this.logFilePath, line, "utf8");

    const eventRecord = {
      timestamp,
      step,
      message: cleanMessage
    };
    fs.appendFileSync(this.jsonlFilePath, JSON.stringify(eventRecord) + "\n", "utf8");
  }
}
