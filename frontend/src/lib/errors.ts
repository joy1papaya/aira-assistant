/** Short, plain reasons for chat errors. Shown under the failed message. */
const SHORT_REASONS: Record<string, string> = {
  CONNECTION_LOST: 'Connection lost while waiting for the reply.',
  CONNECTION_CLOSED: 'The connection was closed.',
  NOT_CONNECTED: 'Not connected to the backend.',
  TIMEOUT: 'The backend did not answer in time.',
  SEND_FAILED: 'The message could not be sent.',
  INVALID_RESPONSE: 'The backend sent an invalid reply.',
  INVALID_MESSAGE: 'The message is not valid.',
  INVALID_REQUEST_ID: 'The request id is not valid.',
  MESSAGE_TOO_LARGE: 'The message is too large.',
  INVALID_PAYLOAD: 'The backend rejected the message.',
  INTERNAL_ERROR: 'The backend had an internal error.',
};

/** Turn an error code and message into one short line for the chat. */
export function describeError(errorCode: string | undefined, fallback: string | undefined): string {
  if (errorCode && SHORT_REASONS[errorCode]) return SHORT_REASONS[errorCode];
  const text = (fallback ?? '').trim();
  return text || 'Something went wrong.';
}
