import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { ZodError } from 'zod';
import type { Request, Response } from 'express';
import { AppError, ERROR_CODES, ErrorCode, errorTitle } from './errors';

interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  code: ErrorCode;
  detail: string;
  instance: string;
  requestId?: string;
  errors?: unknown;
}

function requestPath(req: Request): string {
  return req.originalUrl?.split('?')[0] ?? req.url;
}

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();
    const requestId = (request as Request & { id?: string }).id;
    const instance = requestPath(request);

    let problem: ProblemDetails;

    if (exception instanceof AppError) {
      problem = this.problem(exception.code, exception.message, exception.status, instance, requestId);
      if (exception.details !== undefined) problem.errors = exception.details;
      if (exception.retryAfterSeconds !== undefined) {
        response.setHeader('Retry-After', String(exception.retryAfterSeconds));
      }
    } else if (exception instanceof ZodError) {
      problem = this.problem(
        ERROR_CODES.VALIDATION_ERROR,
        'Request payload is invalid',
        422,
        instance,
        requestId,
      );
      problem.errors = exception.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }));
    } else if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      const message =
        typeof body === 'string'
          ? body
          : typeof body === 'object' && body !== null && 'message' in body
            ? String((body as { message: unknown }).message)
            : exception.message;
      const code = this.codeForStatus(status);
      problem = this.problem(code, message, status, instance, requestId);
    } else {
      problem = this.problem(
        ERROR_CODES.INTERNAL_ERROR,
        'An unexpected error occurred',
        HttpStatus.INTERNAL_SERVER_ERROR,
        instance,
        requestId,
      );
      this.logger.error(
        `Unhandled exception on ${request.method} ${instance}${requestId ? ` (requestId=${requestId})` : ''}`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }

    response.status(problem.status).json(problem);
  }

  private codeForStatus(status: number): ErrorCode {
    switch (status) {
      case 400:
      case 422:
        return ERROR_CODES.VALIDATION_ERROR;
      case 401:
        return ERROR_CODES.UNAUTHENTICATED;
      case 402:
        return ERROR_CODES.SUBSCRIPTION_REQUIRED;
      case 403:
        return ERROR_CODES.FORBIDDEN;
      case 404:
        return ERROR_CODES.NOT_FOUND;
      case 409:
        return ERROR_CODES.CONFLICT;
      case 429:
        return ERROR_CODES.RATE_LIMITED;
      default:
        return status >= 500 ? ERROR_CODES.INTERNAL_ERROR : ERROR_CODES.VALIDATION_ERROR;
    }
  }

  private problem(
    code: ErrorCode,
    detail: string,
    status: number,
    instance: string,
    requestId?: string,
  ): ProblemDetails {
    return {
      type: `https://docs.fondeo.app/errors/${code}`,
      title: errorTitle(code),
      status,
      code,
      detail,
      instance,
      ...(requestId === undefined ? {} : { requestId }),
    };
  }
}
