import { createHash } from "node:crypto";
import { after, NextResponse } from "next/server";
import { writeAuditSnapshot } from "@stay-ops/audit";
import { attachTraceToResponse, apiError, respondAuthError } from "@/lib/apiError";
import { getClientIp } from "@/lib/clientIp";
import { prisma } from "@/lib/prisma";
import { LoginBodySchema, loginWithEmailPassword } from "@/modules/auth/service";
import { AuthError } from "@/modules/auth/errors";
import {
  assertLoginAllowed,
  clearLoginFailures,
  dropPendingLoginAttempt,
  recordPendingLoginAttempt,
} from "@/modules/auth/loginThrottle";
import { setSessionCookie } from "@/modules/auth/session";
import { checkTwoStepCode } from "@/modules/auth/twoStep";
import { alertBlocked, alertNewPlace, isFirstBlockInAWhile, isNewPlace } from "@/server/monitoring/signInAlerts";

/** Sends an alert after the answer has gone out; outside a request (tests) it simply runs. */
function later(task: () => Promise<unknown>) {
  try {
    after(task);
  } catch {
    void task();
  }
}

function emailNormFromBody(email: string) {
  return email.trim().toLowerCase();
}

function emailHash(emailNorm: string) {
  return createHash("sha256").update(emailNorm, "utf8").digest("hex");
}

async function postLogin(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(request, "VALIDATION_ERROR", "Invalid request body", 400);
  }

  const parsed = LoginBodySchema.safeParse(body);
  if (!parsed.success) {
    return apiError(request, "VALIDATION_ERROR", "Invalid request body", 400, parsed.error.flatten());
  }

  const emailNorm = emailNormFromBody(parsed.data.email);
  const ip = getClientIp(request);

  const pendingId = await recordPendingLoginAttempt(emailNorm, ip);
  try {
    await assertLoginAllowed(emailNorm, ip, 1);
  } catch (err) {
    await dropPendingLoginAttempt(pendingId).catch(() => undefined);
    if (err instanceof AuthError && err.code === "RATE_LIMITED") {
      const alertCtx = { email: emailNorm, ip, headers: request.headers, auditEntityId: emailHash(emailNorm) };
      if (await isFirstBlockInAWhile(alertCtx)) later(() => alertBlocked(alertCtx));
      try {
        await prisma.$transaction(async (tx) => {
          await writeAuditSnapshot(tx, {
            entityType: "auth",
            entityId: emailHash(emailNorm),
            action: "auth.login.locked_out",
            before: {},
            after: { blocked: true },
            meta: { ip, emailHash: emailHash(emailNorm) },
          });
        });
      } catch {
        // audit must not block lockout response
      }
      return respondAuthError(request, err);
    }
    throw err;
  }

  try {
    const result = await loginWithEmailPassword(parsed.data);
    if ((await checkTwoStepCode(result.user.id, parsed.data.code)) === "wrong") {
      if (!parsed.data.code) {
        // The password was right: ask for the code without counting a failure.
        await dropPendingLoginAttempt(pendingId).catch(() => undefined);
        return respondAuthError(
          request,
          new AuthError({
            code: "TWO_STEP_REQUIRED",
            status: 401,
            message: "Enter the code from the authenticator app",
          }),
        );
      }
      throw new AuthError({ code: "WRONG_CODE", status: 401, message: "Wrong code" });
    }
    await clearLoginFailures(emailNorm);
    const alertCtx = { email: emailNorm, ip, headers: request.headers, auditEntityId: emailHash(emailNorm) };
    if (await isNewPlace(alertCtx)) later(() => alertNewPlace(alertCtx));

    await prisma.$transaction(async (tx) => {
      await tx.loginAttempt.create({
        data: { email: emailNorm, ip, succeeded: true },
      });
      await writeAuditSnapshot(tx, {
        actorUserId: result.user.id,
        entityType: "auth",
        entityId: result.user.id,
        action: "auth.login.succeeded",
        before: {},
        after: { ok: true },
        meta: { ip, emailHash: emailHash(emailNorm) },
      });
    });

    const response = NextResponse.json(
      {
        data: {
          user: result.user,
          sessionExpiresAt: result.sessionExpiresAt,
        },
      },
      { status: 200 },
    );

    setSessionCookie(response, result.token, new Date(result.sessionExpiresAt));

    return attachTraceToResponse(request, response);
  } catch (err) {
    if (err instanceof AuthError) {
      if (err.code === "INVALID_CREDENTIALS" || err.code === "WRONG_CODE") {
        try {
          // The failure itself was written before the check (recordPendingLoginAttempt).
          await prisma.$transaction(async (tx) => {
            await writeAuditSnapshot(tx, {
              entityType: "auth",
              entityId: emailHash(emailNorm),
              action: "auth.login.failed",
              before: {},
              after: { ok: false },
              meta: { ip, emailHash: emailHash(emailNorm) },
            });
          });
        } catch {
          // still return 401
        }
        return respondAuthError(request, err);
      }
      await dropPendingLoginAttempt(pendingId).catch(() => undefined);
      return respondAuthError(request, err);
    }
    await dropPendingLoginAttempt(pendingId).catch(() => undefined);
    throw err;
  }
}

export const POST = postLogin;
