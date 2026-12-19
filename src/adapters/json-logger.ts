import type { LogFields, Logger } from '../ports/logger.js';

/** Writes one JSON object per line to stderr. stdout is reserved for the run summary. */
export class JsonLogger implements Logger {
  info(message: string, fields?: LogFields): void {
    this.write('info', message, fields);
  }

  warn(message: string, fields?: LogFields): void {
    this.write('warn', message, fields);
  }

  error(message: string, fields?: LogFields): void {
    this.write('error', message, fields);
  }

  private write(level: string, message: string, fields: LogFields = {}): void {
    const record = { time: new Date().toISOString(), level, message, ...fields };
    console.error(
      JSON.stringify(record, (_key, value: unknown) =>
        // Errors have no enumerable properties and would be logged as {}.
        value instanceof Error ? value.message : value,
      ),
    );
  }
}
