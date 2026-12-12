# Exception handling

Hadanaty uses one error contract from the Worker to the browser:

```json
{
  "error": "رسالة آمنة للمستخدم",
  "code": "VALIDATION_ERROR",
  "requestId": "correlation-id"
}
```

## Backend

Business and boundary failures throw `AppException` from `worker/exceptions.ts`.
Use the factory that matches the outcome:

- `bad` → invalid input (`400`, `VALIDATION_ERROR`)
- `unauthorized` → missing or invalid login (`401`, `AUTHENTICATION_REQUIRED`)
- `forbidden` → authenticated but not allowed (`403`, `FORBIDDEN`)
- `notFound` → resource does not exist in the current scope (`404`, `NOT_FOUND`)
- `conflict` → valid request conflicts with current state (`409`, `CONFLICT`)
- `rateLimited` → request frequency exceeded (`429`, `RATE_LIMITED`)

Unexpected errors are logged server-side and returned as `INTERNAL_ERROR`; stack traces and secrets never cross the API boundary. Every response carries `X-Request-Id` and the JSON payload repeats it for support diagnostics.

## Frontend

`apiFetch` converts HTTP failures and network failures to `ApiException` in `src/services/errors.ts`. Components may continue to use `error.message`, but new code should use `toUserMessage(error)` and preserve the request ID when reporting an issue. The application-level error boundary handles rendering failures and offers a safe reload instead of leaving a blank screen.

## Rules

1. Throw typed exceptions at the boundary where the problem is known.
2. Keep messages user-safe and in Arabic; put technical detail in server logs only.
3. Do not use exceptions for normal empty results.
4. Add a regression test for every new exception path.
