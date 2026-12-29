/** HS256 session secrets shorter than this are refused at startup. */
export const MIN_JWT_SECRET_LENGTH = 32;

/** Why the server must not start, or null when JWT_SECRET is usable. */
export function jwtSecretProblem(secret: string | undefined): string | null {
  if (!secret) return "JWT_SECRET is not set. Set a random secret of at least 32 characters before starting the server.";
  if (secret.length < MIN_JWT_SECRET_LENGTH) {
    return `JWT_SECRET is too short. Use at least ${MIN_JWT_SECRET_LENGTH} characters.`;
  }
  return null;
}

export function assertJwtSecret(secret: string | undefined = process.env.JWT_SECRET): void {
  const problem = jwtSecretProblem(secret);
  if (problem) throw new Error(problem);
}
