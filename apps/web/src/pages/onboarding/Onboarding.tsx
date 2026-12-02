import { useLingui } from "@lingui/react/macro";
import { Button } from "@rakazo/ui-web";
import { useEffect, useId, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { AccountMenu } from "../../components/account/AccountMenu";
import { SignupSurvey } from "../../components/account/SignupSurvey";
import { PageLoading } from "../../components/PageLoading";
import { catalogDestination } from "../../lib/auth/sign-in-next";
import { useSignOut } from "../../lib/auth/sign-out";
import { getActiveUiLocale } from "../../lib/locale/i18n";
import type { ModelCatalogEntry } from "../../lib/models/model-auth";
import { rpc } from "../../lib/query/rpc";
import { errorText } from "../../lib/query/user-error";
import { FirstBotRetry } from "./first-bot";
import { ModelStep } from "./model-step";
import { useOnboardingModel } from "./use-onboarding-model";

export function OnboardingPage() {
  const { t } = useLingui();
  const [params] = useSearchParams();
  const catalogNext = catalogDestination(params.get("next") ?? "");
  const navigate = useNavigate();
  const fieldId = useId();
  // The URL holds the survey and model steps, so /onboarding/survey and /onboarding/model open directly.
  const { step: routeStep } = useParams();
  const linkedStep = routeStep === "survey" || routeStep === "model" ? routeStep : undefined;
  const [creatingBot, setCreatingBot] = useState(false);
  const [surveyDone, setSurveyDone] = useState(false);
  const step = creatingBot ? "bot" : surveyDone ? "loading" : (linkedStep ?? "loading");
  const [billingEnabled, setBillingEnabled] = useState(false);
  // The step after the survey; null until me loads.
  const [afterSurvey, setAfterSurvey] = useState<"model" | "bot" | null>(null);
  const [catalog, setCatalog] = useState<ModelCatalogEntry[]>([]);
  const [catalogAttempt, setCatalogAttempt] = useState(0);
  const [catalogFailed, setCatalogFailed] = useState(false);
  const model = useOnboardingModel({
    catalog,
    billingEnabled,
    onConnected: () => goTo("bot"),
  });
  const { error, modelProbe, setError } = model;
  const createStartedRef = useRef(false);
  const { signingOut, logOut } = useSignOut("/sign-in", setError);

  useEffect(() => {
    const leaving = new AbortController();
    const { signal } = leaving;
    void rpc
      .me(undefined, { signal })
      .then((me) => {
        if (signal.aborted) return;
        setBillingEnabled(me.billingEnabled);
        const next = me.needsModel ? "model" : "bot";
        setAfterSurvey(next);
        if (!linkedStep) goTo(me.needsSignupSurvey ? "survey" : next);
      })
      .catch(() => {
        if (signal.aborted) return;
        setAfterSurvey("bot");
        if (!linkedStep) goTo("bot");
      });
    return () => {
      leaving.abort();
      modelProbe.invalidate();
    };
  }, []);

  useEffect(() => {
    if (step !== "model") return;
    const request = new AbortController();
    const { signal } = request;
    void rpc.models.list(undefined, { signal }).then(
      (models) => {
        if (!signal.aborted) {
          setCatalog(models);
          setCatalogFailed(false);
        }
      },
      () => {
        if (!signal.aborted) setCatalogFailed(true);
      },
    );
    return () => request.abort();
  }, [step, catalogAttempt]);

  useEffect(() => {
    if (!surveyDone || !afterSurvey) return;
    setSurveyDone(false);
    goTo(afterSurvey);
  }, [surveyDone, afterSurvey]);

  function goTo(next: "survey" | "model" | "bot") {
    if (next === "bot") setCreatingBot(true);
    const path = next === "bot" ? "/onboarding" : `/onboarding/${next}`;
    navigate(catalogNext ? `${path}?next=${encodeURIComponent(catalogNext)}` : path, {
      replace: true,
    });
  }

  async function createFirstBot() {
    if (createStartedRef.current) return;
    createStartedRef.current = true;
    setError(null);
    // The intro starts inside firstBot, before Shell reports the selected language.
    try {
      await rpc.preferences.update({ locale: getActiveUiLocale() });
    } catch (err) {
      createStartedRef.current = false;
      setError(errorText(err, t`Could not save that choice`));
      return;
    }
    try {
      // The server creates and greets Chief only in a Space that never held a chat; otherwise
      // the app shows the Space as it is.
      const { botId } = await rpc.onboarding.firstBot();
      navigate(catalogNext ?? (botId ? `/app/${botId}` : "/app"));
    } catch (err) {
      createStartedRef.current = false;
      setError(errorText(err, t`Could not create your bot`));
    }
  }

  useEffect(() => {
    if (step !== "bot") return;
    void createFirstBot();
  }, [step]);

  // Loading, and creating the first bot, both wait on one spinner until the chat opens.
  if (step === "loading" || (step === "bot" && !error)) return <PageLoading />;

  return (
    <div className="min-h-full bg-background px-6 py-12" data-rakazo-surface="onboarding">
      <AccountMenu signingOut={signingOut} onLogOut={() => void logOut()} />
      <div className="mx-auto w-full max-w-[560px]">
        {step === "survey" ? <SignupSurvey onDone={() => setSurveyDone(true)} /> : null}
        {step === "model" ? (
          <>
            {catalogFailed ? (
              <div className="mb-4 flex items-center gap-3 text-body text-muted-foreground">
                <p role="alert">{t`Could not load models`}</p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setCatalogFailed(false);
                    setCatalogAttempt((attempt) => attempt + 1);
                  }}
                >
                  {t`Try again`}
                </Button>
              </div>
            ) : null}
            <ModelStep model={model} fieldId={fieldId} />
          </>
        ) : null}
        {step === "bot" ? (
          <FirstBotRetry error={error} onRetry={() => void createFirstBot()} />
        ) : null}
      </div>
    </div>
  );
}
