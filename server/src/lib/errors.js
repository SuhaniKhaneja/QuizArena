export class AppError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function toResponse(error) {
  if (error instanceof AppError) return { status: error.status, message: error.message };
  if (error.name === 'ValidationError' || error.name === 'CastError') {
    return { status: 400, message: error.message };
  }
  if (error.code === 11000) return { status: 409, message: 'Already exists' };
  if (error.type === 'entity.parse.failed') return { status: 400, message: 'Malformed JSON' };
  console.error(error);
  return { status: 500, message: 'Something went wrong' };
}
