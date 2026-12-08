import type { LogField, LogFieldNameToValue, LogLevel } from "@/Protocols/LogProtocol.ts";
import { RedactUtil } from "@/Utils/RedactUtil.ts";
import { SecretUtil } from "@/Utils/SecretUtil.ts";

const LEVELS_FROM_LEAST_TO_MOST_VERBOSE: readonly LogLevel[] = ["error", "warn", "info", "debug"];

export class LogUtil {
  private static threshold: LogLevel = "info";

  static setLevel(level: LogLevel): void {
    LogUtil.threshold = level;
  }

  static logDebug(event: string, fields: LogFieldNameToValue = {}): void {
    LogUtil.write("debug", event, fields);
  }

  static logInfo(event: string, fields: LogFieldNameToValue = {}): void {
    LogUtil.write("info", event, fields);
  }

  static logWarn(event: string, fields: LogFieldNameToValue = {}): void {
    LogUtil.write("warn", event, fields);
  }

  static logError(event: string, fields: LogFieldNameToValue = {}): void {
    LogUtil.write("error", event, fields);
  }

  static showMessage(text: string): void {
    // Why: stdout belongs to the MCP protocol, so text for a person also goes to stderr.
    process.stderr.write(`${text}\n`);
  }

  private static write(level: LogLevel, event: string, fields: LogFieldNameToValue): void {
    const findVerbosity = (name: LogLevel): number => LEVELS_FROM_LEAST_TO_MOST_VERBOSE.indexOf(name);
    if (findVerbosity(level) > findVerbosity(LogUtil.threshold)) {
      return;
    }
    const secrets = SecretUtil.list();
    const redactField = (name: string, value: LogField): readonly [string, unknown] => {
      const redactedValue = RedactUtil.redactValue(value, secrets);
      return [name, redactedValue];
    };
    const redactedFields = Object.fromEntries(Object.entries(fields).map(([name, value]) => redactField(name, value)));
    const redactedEvent = RedactUtil.redactText(event, secrets);
    // Why: the time is the first field of every line, in UTC, so lines from one process can be ordered when a bug is traced.
    const line = { time: new Date().toISOString(), level, event: redactedEvent, ...redactedFields };
    // Why: stdout belongs to the MCP protocol, so every log line goes to stderr.
    process.stderr.write(`${JSON.stringify(line)}\n`);
  }
}
