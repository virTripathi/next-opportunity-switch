import { ConsoleLogger, Injectable, LogLevel } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import { config } from '../config/index.js';

export interface StructuredLogEntry {
  timestamp: string;
  level: LogLevel;
  context: string;
  message: string;
  pid: number;
  stack?: string;
}

@Injectable()
export class AppLogger extends ConsoleLogger {
  private readonly logFilePath: string;

  constructor(context?: string) {
    super(context || 'Switch');
    const configuredPath = config('app.logFilePath', 'logs/app.log.json');
    this.logFilePath = path.isAbsolute(configuredPath)
      ? configuredPath
      : path.resolve(process.cwd(), configuredPath);

    this.ensureLogDirectoryExists();
  }

  private ensureLogDirectoryExists(): void {
    try {
      const dir = path.dirname(this.logFilePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
    } catch {
      // Non-fatal if filesystem is restricted
    }
  }

  private writeJsonLine(entry: StructuredLogEntry): void {
    try {
      const jsonLine = JSON.stringify(entry) + '\n';
      fs.appendFileSync(this.logFilePath, jsonLine, 'utf-8');
    } catch {
      // In case of write failure, don't crash the application
    }
  }

  protected override printMessages(
    messages: unknown[],
    context = '',
    logLevel: LogLevel = 'log',
    writeStreamType?: 'stdout' | 'stderr',
  ): void {
    // 1. Output to Console (standard NestJS styling)
    super.printMessages(messages, context, logLevel, writeStreamType);

    // 2. Append structured JSON entry to logs/app.log.json
    const messageStr = messages
      .map((m) => (typeof m === 'object' ? JSON.stringify(m) : String(m)))
      .join(' ');

    const entry: StructuredLogEntry = {
      timestamp: new Date().toISOString(),
      level: logLevel,
      context: context || this.context || 'Switch',
      message: messageStr,
      pid: process.pid,
    };

    this.writeJsonLine(entry);
  }

  override error(message: unknown, ...optionalParams: unknown[]): void {
    super.error(message, ...optionalParams);

    const stack = optionalParams.find((p) => typeof p === 'string' && p.includes('\n')) as string | undefined;
    const entry: StructuredLogEntry = {
      timestamp: new Date().toISOString(),
      level: 'error',
      context: this.context || 'Switch',
      message: typeof message === 'object' ? JSON.stringify(message) : String(message),
      pid: process.pid,
      stack,
    };

    this.writeJsonLine(entry);
  }
}

