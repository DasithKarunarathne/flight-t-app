import { ArgumentsHost, Catch, ExceptionFilter } from '@nestjs/common';

/** A business-rule or permission failure. Becomes an HTTP error or a failed tool result. */
export class AppError extends Error {
  constructor(
    readonly errorCode: string,
    message: string,
    readonly statusCode = 409,
  ) {
    super(message);
  }
}

export const forbidden = (message: string) => new AppError('FORBIDDEN', message, 403);

@Catch(AppError)
export class AppErrorFilter implements ExceptionFilter {
  catch(err: AppError, host: ArgumentsHost) {
    host
      .switchToHttp()
      .getResponse()
      .status(err.statusCode)
      .json({ errorCode: err.errorCode, message: err.message, statusCode: err.statusCode });
  }
}
