import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState, type FormEvent } from "react";
import { useTRPC } from "@/api/client";
import { useErrorText } from "@/api/errors";
import { cn } from "@/ui/cn";
import { fieldClass } from "@/ui/field";
import { Button } from "@/ui/Button";
import { FoldCard } from "./FoldCard";

type Setup = { secret: string; uri: string; qrDataUrl: string };

/** The secret in groups of four, easier to type into an app by hand. */
function grouped(secret: string): string {
  return secret.replace(/(.{4})/g, "$1 ").trim();
}

/**
 * Two-step sign-in for an admin: scan the QR code with an authenticator app, type its first code, and from then on
 * every sign-in asks for a code after the password. Switching it off needs the password and a code.
 */
export function TwoStepCard() {
  const t = useTranslations("settingsScreen.twoStep");
  const errorText = useErrorText();
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const ids = useId();
  const status = useQuery(trpc.me.twoStep.queryOptions());
  const [setup, setSetup] = useState<Setup | null>(null);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const refresh = () => void queryClient.invalidateQueries({ queryKey: trpc.me.twoStep.queryKey() });
  const onError = (error: unknown) => {
    setDone(null);
    setProblem(errorText(error));
  };
  const start = useMutation(
    trpc.me.startTwoStep.mutationOptions({
      meta: { handlesErrors: true },
      onSuccess: (data) => {
        setSetup(data);
        setCode("");
        setProblem(null);
        setDone(null);
      },
      onError,
    }),
  );
  const confirm = useMutation(
    trpc.me.confirmTwoStep.mutationOptions({
      meta: { handlesErrors: true },
      onSuccess: () => {
        setSetup(null);
        setCode("");
        setProblem(null);
        setDone(t("enabled"));
        refresh();
      },
      onError,
    }),
  );
  const disable = useMutation(
    trpc.me.disableTwoStep.mutationOptions({
      meta: { handlesErrors: true },
      onSuccess: () => {
        setCode("");
        setPassword("");
        setProblem(null);
        setDone(t("disabled"));
        refresh();
      },
      onError,
    }),
  );

  function submitConfirm(event: FormEvent) {
    event.preventDefault();
    if (!code.trim()) return setProblem(t("needCode"));
    confirm.mutate({ code: code.trim() });
  }

  function submitDisable(event: FormEvent) {
    event.preventDefault();
    if (!code.trim() || !password) return setProblem(t("fillBoth"));
    disable.mutate({ code: code.trim(), currentPassword: password });
  }

  const codeField = (
    <div className="flex flex-col gap-1">
      <label htmlFor={`${ids}-code`} className="text-base font-medium">
        {t("code")}
      </label>
      <input
        id={`${ids}-code`}
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={7}
        value={code}
        onChange={(e) => setCode(e.target.value)}
        className={cn(fieldClass, "w-full max-w-[12rem]")}
      />
    </div>
  );
  const messages = (
    <>
      {problem ? (
        <p role="alert" className="bg-danger-soft text-text rounded-sm p-4 text-base font-medium">
          {problem}
        </p>
      ) : null}
      {done ? (
        <p role="status" className="bg-success-soft text-success-text rounded-sm p-4 text-base font-medium">
          {done}
        </p>
      ) : null}
    </>
  );

  return (
    <FoldCard summary={t("title")} testId="settings-two-step">
      <p className="text-base">{status.data?.enabled ? t("on") : t("off")}</p>
      {status.data?.enabled ? (
        <form onSubmit={submitDisable} className="flex flex-col gap-4" noValidate>
          <p className="text-text-muted text-sm">{t("turnOffText")}</p>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${ids}-password`} className="text-base font-medium">
              {t("password")}
            </label>
            <input
              id={`${ids}-password`}
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={cn(fieldClass, "w-full max-w-md")}
            />
          </div>
          {codeField}
          {messages}
          <div>
            <Button type="submit" variant="secondary" size="lg" loading={disable.isPending} loadingLabel={t("saving")}>
              {t("turnOff")}
            </Button>
          </div>
        </form>
      ) : setup ? (
        <form onSubmit={submitConfirm} className="flex flex-col gap-4" noValidate>
          <p className="text-base">{t("scan")}</p>
          {/* A data: URL made on the server from the otpauth address; no outside image service sees the secret. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={setup.qrDataUrl} alt={t("qrAlt")} width={240} height={240} className="rounded-sm bg-white p-2" />
          <p className="text-text-muted text-sm">{t("typeInstead")}</p>
          <p className="font-mono text-base tracking-wider break-all" data-testid="two-step-secret">
            {grouped(setup.secret)}
          </p>
          <a href={setup.uri} className="text-accent text-base underline">
            {t("openApp")}
          </a>
          {codeField}
          {messages}
          <div>
            <Button
              type="submit"
              variant="primary"
              size="lg"
              icon={ShieldCheck}
              loading={confirm.isPending}
              loadingLabel={t("saving")}
            >
              {t("confirm")}
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-col gap-4">
          <p className="text-text-muted text-sm">{t("why")}</p>
          {messages}
          <div>
            <Button
              variant="secondary"
              size="lg"
              icon={ShieldCheck}
              loading={start.isPending}
              loadingLabel={t("saving")}
              onClick={() => start.mutate()}
            >
              {t("turnOn")}
            </Button>
          </div>
        </div>
      )}
    </FoldCard>
  );
}
