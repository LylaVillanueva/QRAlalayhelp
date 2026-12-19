import { authConfirmationRedirect, PUBLIC_AUTH_CONFIRMATION_URL } from "./auth-confirmation.ts";

Deno.test("auth confirmation uses the public website when configuration is absent", () => {
  if (authConfirmationRedirect(undefined) !== PUBLIC_AUTH_CONFIRMATION_URL) throw new Error("wrong fallback");
  if (authConfirmationRedirect(" ") !== PUBLIC_AUTH_CONFIRMATION_URL) throw new Error("wrong blank fallback");
});

Deno.test("auth confirmation accepts only the exact public confirmation route", () => {
  if (authConfirmationRedirect(PUBLIC_AUTH_CONFIRMATION_URL) !== PUBLIC_AUTH_CONFIRMATION_URL) throw new Error("wrong route");
  for (const value of ["http://localhost:3000/auth/confirm", "https://qralalay.app/auth/confirm",
    "https://www.qralalay.app/", "https://www.qralalay.app/auth/confirm?next=https://attacker.invalid"]) {
    let rejected = false;
    try { authConfirmationRedirect(value); } catch { rejected = true; }
    if (!rejected) throw new Error("unsafe auth redirect accepted");
  }
});
