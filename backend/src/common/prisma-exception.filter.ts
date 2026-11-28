import { ArgumentsHost, Catch, ExceptionFilter } from '@nestjs/common';
import { Prisma } from '@prisma/client';

/** Maps common Prisma errors to proper HTTP status codes instead of 500s. */
@Catch(Prisma.PrismaClientKnownRequestError)
export class PrismaExceptionFilter implements ExceptionFilter {
  catch(e: Prisma.PrismaClientKnownRequestError, host: ArgumentsHost) {
    const map: Record<string, [number, string]> = {
      P2002: [409, `Already exists: ${(e.meta?.target as string[] | undefined)?.join(', ') ?? 'unique field'}`],
      P2003: [409, 'Record is referenced by other data (e.g. orders) and cannot be removed'],
      P2025: [404, 'Record not found'],
    };
    const [statusCode, message] = map[e.code] ?? [500, 'Database error'];
    host.switchToHttp().getResponse().status(statusCode).json({ statusCode, message });
  }
}
