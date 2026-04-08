/**
 * Backend logging utility with severity levels
 */

const LOG_LEVELS = {
  DEBUG: 0,
  INFO: 1,
  WARN: 2,
  ERROR: 3,
};

const isDev = process.env.NODE_ENV !== 'production';

class Logger {
  constructor(name = 'SecureWay-Backend', level = isDev ? LOG_LEVELS.DEBUG : LOG_LEVELS.INFO) {
    this.name = name;
    this.level = level;
  }

  formatLog(severity, message, data) {
    const timestamp = new Date().toISOString();
    const levelName = Object.keys(LOG_LEVELS).find(k => LOG_LEVELS[k] === severity);
    const prefix = `[${timestamp}] [${this.name}] [${levelName}]`;
    
    if (data) {
      return `${prefix} ${message} ${JSON.stringify(data)}`;
    }
    return `${prefix} ${message}`;
  }

  log(severity, message, data) {
    if (severity < this.level) return;

    const logMessage = this.formatLog(severity, message, data);

    // Log to appropriate stream
    if (severity >= LOG_LEVELS.ERROR) {
      console.error(logMessage);
    } else if (severity === LOG_LEVELS.WARN) {
      console.warn(logMessage);
    } else {
      console.log(logMessage);
    }

    // TODO: Send to centralized logging service in production
    // if (!isDev && severity >= LOG_LEVELS.ERROR) {
    //   this.reportError(message, data);
    // }
  }

  debug(message, data) {
    this.log(LOG_LEVELS.DEBUG, message, data);
  }

  info(message, data) {
    this.log(LOG_LEVELS.INFO, message, data);
  }

  warn(message, data) {
    this.log(LOG_LEVELS.WARN, message, data);
  }

  error(message, data) {
    this.log(LOG_LEVELS.ERROR, message, data);
  }
}

export const logger = new Logger('SecureWay-Backend');
