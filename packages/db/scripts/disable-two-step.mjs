/**
 * Turns off two-step sign-in for one account, for when its phone (and authenticator app) is lost.
 * The password still has to be right; only the code is no longer asked for.
 *
 * Usage: TWO_STEP_EMAIL=you@example.com pnpm --filter @stay-ops/db run disable-two-step
 * In production: the "Turn off two-step sign-in" GitHub workflow (production environment secrets).
 */
import { PrismaClient } from "@prisma/client";

const email = process.env.TWO_STEP_EMAIL?.trim().toLowerCase() ?? "";

if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error("Set TWO_STEP_EMAIL to a valid email address.");
  process.exit(1);
}

const prisma = new PrismaClient();
try {
  const users = await prisma.user.findMany({ select: { id: true, email: true } });
  const user = users.find((u) => u.email.trim().toLowerCase() === email);
  if (!user) {
    console.error("No user with that email.");
    process.exit(1);
  }
  const res = await prisma.setting.deleteMany({
    where: { key: { in: [`twoStep:${user.id}`, `twoStepSetup:${user.id}`] } },
  });
  console.log(res.count > 0 ? "Two-step sign-in is now off for that account." : "That account had no two-step sign-in.");
} finally {
  await prisma.$disconnect();
}
